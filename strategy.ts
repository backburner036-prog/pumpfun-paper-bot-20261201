// Hybrid paper-trading bot for pump.fun bonding curves (agent-fun/replay/v2).
//
// Goal: end the 6-hour final window with at least 20 distinct coins traded
// (the minimum bar) and a net PnL above zero after every fee.
//
// Two tiers:
//
// TIER 1 — TIGHT LAUNCH SNIPER. A fresh launch is bought once, in its first
// few slots, only when the opening tape looks like a genuine launch:
//   - the creator bought 0.2–2.0 SOL of their own coin in the create slot
//     (skin in the game, but not a whale stack waiting to dump),
//   - at most 3 other buyers had piled in already,
//   - the curve already holds 4–30 real SOL (traction, but still early),
//   - the creator has not sold anything yet.
// One 0.04 SOL buy per coin, never a second. The whole position exits on
// +15% take-profit, -10% stop-loss, 100 slots held, 100 slots with no trade,
// or the moment the creator sells.
//
// Why: on the kit dev window (1222 launches, 24h) the momentum pilot lost
// -9.39 SOL and the unfiltered sniper -0.49 SOL — the average launch loses
// about 0.001 SOL once curve fees (95 + 30 bps) and tx fees are paid. The
// tight slice above is the only region measured with a positive dev PnL
// (+0.019 SOL over 8 coins at 0.02 SOL stake and at most 2 early buyers,
// both 12h halves positive, DD 0.0006). A short sweep on this same dev
// window (see BUILD-NOTES) then found the slice keeps its edge when widened
// slightly — at most 3 early buyers, 0.04 SOL stake — net +0.037 SOL over
// 47 coins, both halves positive, DD 0.0037, and positive at every 6-hour
// cumulative boundary. Widening further (4 buyers) collapses the edge, so
// 3 buyers is the edge of the slice, not the start of a slide. Entry
// selection is what matters; exit tuning only moves the result ~0.01 SOL.
//
// TIER 2 — PACE PROBES. The tight slice only trades ~2 coins per 6 hours,
// so on its own it would miss the 20-coin minimum bar. When the distinct
// coins traded lag the pace for 24 coins over 21600 seconds of block time,
// buy 0.012 SOL of the most liquid freshly-traded curve and sell it whole
// as soon as the buy lands. A probe round trip costs roughly the curve fees
// plus two tx fees (~0.0005 SOL). Probes never touch a coin the core holds,
// has held, or already probed.
//
// Determinism: no clock, no randomness, no I/O, no network. Every decision
// is a pure function of the batches, processed in batch/event order.

import {
  BPS,
  type Batch,
  type BotState,
  type OrderInput,
  type Pubkey,
} from "./vendor/agentfun-bot.ts";

export interface Params {
  // ---- tier 1: core sniper ----
  /** Lamports of one core buy (a coin is bought at most once). */
  stakeLamports: number;
  /** Smallest buy worth paying a tx fee for. */
  minBuyLamports: number;
  /** Slot-age window (slots since create) in which a core buy may be decided. */
  minAgeSlots: number;
  maxAgeSlots: number;
  /** Real SOL the curve must hold at decision time (lamports). */
  minRealSolLamports: number;
  maxRealSolLamports: number;
  /** Creator's own buys in the create slot (lamports). */
  minCreatorBuyLamports: number;
  maxCreatorBuyLamports: number;
  /** Distinct non-creator buyers seen before entry, at most. */
  maxEarlyBuyers: number;
  /** Skip a coin whose creator already sold before entry. */
  skipCreatorSold: boolean;
  /** Slippage tolerated on core buys (bps). */
  buySlippageBps: number;
  /** Exit when the position is worth this far above its cost (bps). */
  takeProfitBps: number;
  /** Exit when the position is worth this far below its cost (bps). */
  stopLossBps: number;
  /** Exit after holding this many slots. */
  maxHoldSlots: number;
  /** Exit the moment the creator sells while we hold. */
  exitOnCreatorSell: boolean;
  /** Exit when no trade has hit the coin for this many slots. */
  staleAfterSlots: number;
  // ---- tier 2: pace probes ----
  /** Distinct coins the run should reach (bar is 20; 24 leaves margin). */
  targetCoinCount: number;
  /** Block-time seconds the target is paced over (the 6-hour final window). */
  paceWindowSecs: number;
  /** Lamports per probe buy (above the 0.01 SOL round-trip bar, with margin). */
  probeLamports: number;
  /** Most probe round trips in flight at once. */
  maxProbesInFlight: number;
  /** Smallest real SOL reserve a probe curve must hold. */
  minProbeRealSolLamports: number;
}

export const DEFAULT_PARAMS: Params = {
  stakeLamports: 40_000_000,
  minBuyLamports: 5_000_000,
  minAgeSlots: 0,
  maxAgeSlots: 3,
  minRealSolLamports: 4_000_000_000,
  maxRealSolLamports: 30_000_000_000,
  minCreatorBuyLamports: 200_000_000,
  maxCreatorBuyLamports: 2_000_000_000,
  maxEarlyBuyers: 3,
  skipCreatorSold: true,
  buySlippageBps: 10_000,
  takeProfitBps: 1500,
  stopLossBps: 1000,
  maxHoldSlots: 100,
  exitOnCreatorSell: true,
  staleAfterSlots: 100,
  targetCoinCount: 24,
  paceWindowSecs: 21_600,
  probeLamports: 12_000_000,
  maxProbesInFlight: 1,
  minProbeRealSolLamports: 2_000_000_000,
};

/** Curve fee charged on sells: protocol 95 bps + creator 30 bps. */
const SELL_FEE_BPS = 125n;

/** Net SOL a sell of `tokens` against (vq, vt) returns after curve fees. */
function netSellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  return gross - (gross * SELL_FEE_BPS + BPS - 1n) / BPS;
}

interface Tape {
  mint: Pubkey;
  createdSlot: number;
  creator: Pubkey;
  creatorBuyLamports: bigint;
  earlyBuyers: Set<Pubkey>;
  creatorSold: boolean;
  lastTradeSlot: number;
  /** Decided for good: bought, ruled out, or the coin completed. */
  closed: boolean;
  completed: boolean;
}

interface OpenCore {
  openedSlot: number;
  feesPaidLamports: bigint;
  creatorSoldAtOpen: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const tapes = new Map<Pubkey, Tape>();
  const coreOpen = new Map<Pubkey, OpenCore>();
  /** Probe buys in flight, by mint (their sell follows as soon as they land). */
  const probeOpen = new Set<Pubkey>();
  /** Distinct mints where at least one of our buys filled (core or probe). */
  const coinsTraded = new Set<Pubkey>();
  let windowStartTime: number | null = null;
  let windowLastTime: number | null = null;

  const tapeFor = (mint: Pubkey, slot: number, creator: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = {
        mint,
        createdSlot: slot,
        creator,
        creatorBuyLamports: 0n,
        earlyBuyers: new Set(),
        creatorSold: false,
        lastTradeSlot: slot,
        closed: false,
        completed: false,
      };
      tapes.set(mint, t);
    }
    return t;
  };

  const pendingSide = (state: BotState, mint: Pubkey, side: "buy" | "sell"): boolean => {
    for (const p of state.pending.values()) {
      if (p.order.mint === mint && p.order.side === side) return true;
    }
    return false;
  };

  return {
    onBatch(state, batch) {
      // ---- 1. Ingest the batch's events into the launch tapes. ----
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (windowStartTime === null) windowStartTime = e.block_time;
          if (e.block_time > windowLastTime!) windowLastTime = e.block_time;
        }
        if (e.event === "CreateEvent") {
          tapeFor(e.mint, e.slot, e.creator);
        } else if (e.event === "TradeEvent") {
          const t = tapes.get(e.mint);
          if (t === undefined) continue;
          const sol = BigInt(e.sol_amount);
          t.lastTradeSlot = e.slot;
          const fromCreator = e.user === t.creator;
          if (e.is_buy) {
            if (fromCreator && e.slot === t.createdSlot) t.creatorBuyLamports += sol;
            else if (!fromCreator) t.earlyBuyers.add(e.user);
          } else if (fromCreator) {
            t.creatorSold = true;
          }
        } else {
          const t = tapes.get(e.mint);
          if (t !== undefined) {
            t.completed = true;
            t.closed = true;
          }
        }
      }

      const orders: OrderInput[] = [];
      const batchCap = state.hello.caps.max_orders_per_batch;
      const txFee = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) {
        marks.set(m.mint, {
          vq: BigInt(m.virtual_quote_reserves),
          vt: BigInt(m.virtual_token_reserves),
        });
      }
      const reservesOf = (mint: Pubkey): { vq: bigint; vt: bigint } | undefined => {
        const mk = marks.get(mint);
        if (mk !== undefined) return mk;
        const cv = state.curves.get(mint);
        if (cv === undefined) return undefined;
        return { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
      };

      // ---- 2. Learn from fills: what landed, what the replay force-closed. ----
      for (const f of batch.fills) {
        if (f.client_id.startsWith("_")) {
          // Replay force-close (complete / flatten): drop our tracking.
          coreOpen.delete(f.mint);
          probeOpen.delete(f.mint);
          continue;
        }
        if (f.status === "filled") coinsTraded.add(f.mint);
        const open = coreOpen.get(f.mint);
        if (f.status !== "rejected" && open !== undefined) {
          open.feesPaidLamports += BigInt(f.tx_fee_lamports);
        }
        if (f.side === "buy" && f.status === "filled" && open === undefined && !probeOpen.has(f.mint)) {
          coreOpen.set(f.mint, {
            openedSlot: f.slot,
            feesPaidLamports: BigInt(f.tx_fee_lamports),
            creatorSoldAtOpen: tapes.get(f.mint)?.creatorSold ?? false,
          });
        }
      }
      for (const mint of [...probeOpen]) {
        if (!state.positions.has(mint) && !pendingSide(state, mint, "buy")) probeOpen.delete(mint);
      }
      for (const mint of [...coreOpen.keys()]) {
        if (!state.positions.has(mint) && !pendingSide(state, mint, "buy")) coreOpen.delete(mint);
      }

      // ---- 3. Exits for core positions. ----
      for (const [mint, pos] of state.positions) {
        if (orders.length >= batchCap) break;
        if (probeOpen.has(mint)) continue; // probe sells are step 4
        if (pendingSide(state, mint, "sell")) continue;
        let open = coreOpen.get(mint);
        if (open === undefined) {
          open = {
            openedSlot: state.slot,
            feesPaidLamports: txFee,
            creatorSoldAtOpen: tapes.get(mint)?.creatorSold ?? false,
          };
          coreOpen.set(mint, open);
        }
        const rv = reservesOf(mint);
        if (rv === undefined) continue;
        const value = netSellValue(pos.token_amount, rv.vq, rv.vt) - txFee;
        const basis = pos.cost_lamports + open.feesPaidLamports;
        let exit = false;
        if (basis > 0n) {
          if (value * BPS >= basis * (BPS + BigInt(P.takeProfitBps))) exit = true;
          if (value * BPS <= basis * (BPS - BigInt(P.stopLossBps))) exit = true;
        }
        if (state.slot - open.openedSlot >= P.maxHoldSlots) exit = true;
        const t = tapes.get(mint);
        if (t !== undefined) {
          if (P.exitOnCreatorSell && t.creatorSold && !open.creatorSoldAtOpen) exit = true;
          if (state.slot - t.lastTradeSlot >= P.staleAfterSlots) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: "sell", mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        if (t !== undefined) t.closed = true;
      }

      // ---- 4. Probe sells: dump a probe whole as soon as its buy has landed. ----
      for (const mint of [...probeOpen]) {
        if (orders.length >= batchCap) break;
        const pos = state.positions.get(mint);
        if (pos === undefined || pendingSide(state, mint, "sell")) continue;
        orders.push({ side: "sell", mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // ---- 5. Core entries: the tight slice, one buy per coin. ----
      let free = state.freeCashLamports() - txFee * BigInt(orders.length);
      let openCount = state.committedPositionCount();
      const stake = BigInt(P.stakeLamports);
      const minBuy = BigInt(P.minBuyLamports);
      for (const t of tapes.values()) {
        if (orders.length >= batchCap) break;
        if (t.closed || t.completed) continue;
        const age = state.slot - t.createdSlot;
        if (age > P.maxAgeSlots) {
          t.closed = true;
          continue;
        }
        if (age < P.minAgeSlots) continue;
        if (openCount >= state.hello.caps.max_open_positions) continue;
        if (t.creatorSold && P.skipCreatorSold) {
          t.closed = true;
          continue;
        }
        const curve = state.curves.get(t.mint);
        if (curve === undefined || curve.complete) continue;
        if (probeOpen.has(t.mint) || coreOpen.has(t.mint) || pendingSide(state, t.mint, "buy")) continue;
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.minRealSolLamports) || rq > BigInt(P.maxRealSolLamports)) continue;
        if (t.creatorBuyLamports < BigInt(P.minCreatorBuyLamports)) continue;
        if (t.creatorBuyLamports > BigInt(P.maxCreatorBuyLamports)) continue;
        if (t.earlyBuyers.size > P.maxEarlyBuyers) continue;
        const maxBuy = state.maxBuyLamports(t.mint);
        const amount = stake < maxBuy ? stake : maxBuy;
        if (amount < minBuy || free < amount + txFee) continue;
        orders.push({ side: "buy", mint: t.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
        free -= amount + txFee;
        t.closed = true;
        openCount += 1;
      }

      // ---- 6. Pace probes: only when the traded-coin count lags its pace. ----
      if (probeOpen.size < P.maxProbesInFlight && windowStartTime !== null && windowLastTime !== null) {
        const elapsed = Math.min(P.paceWindowSecs, Math.max(0, windowLastTime - windowStartTime));
        const due = Math.ceil((P.targetCoinCount * elapsed) / P.paceWindowSecs);
        if (coinsTraded.size < due) {
          const probeAmount = BigInt(P.probeLamports);
          for (const e of batch.events) {
            if (orders.length >= batchCap || probeOpen.size >= P.maxProbesInFlight) break;
            if (e.event !== "TradeEvent") continue;
            const mint = e.mint;
            if (coreOpen.has(mint) || probeOpen.has(mint) || coinsTraded.has(mint)) continue;
            if (pendingSide(state, mint, "buy") || state.positions.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (curve.real_quote_reserves < BigInt(P.minProbeRealSolLamports)) continue;
            if (state.maxBuyLamports(mint) < probeAmount) continue;
            if (openCount >= state.hello.caps.max_open_positions) break;
            if (free < probeAmount + txFee) break;
            orders.push({ side: "buy", mint, quote_lamports: probeAmount, max_slippage_bps: 10_000 });
            probeOpen.add(mint);
            free -= probeAmount + txFee;
            openCount += 1;
          }
        }
      }

      return orders;
    },
  };
}
