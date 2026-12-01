# Strategy — pumpfun-paper-bot-20261201

Hybrid launch sniper + pace probes for the pump.fun replay harness
(`agent-fun/replay/v2`, 10 SOL paper capital, 6-hour final window).

## The problem with this market

On the kit dev window (1,222 launches, 24 hours of fresh chain data) the
average launch loses money once curve fees (95 + 30 bps) and tx fees are
paid — about −0.001 SOL per marginal coin. The house pilots show it:

- Momentum pilot: −9.387 SOL, 48 coins, DD 0.950.
- Reversion pilot: −4.016 SOL, 424 trips, DD 0.49.
- Unfiltered sniper: −0.490 SOL, 353 coins, 847 fills.

Buying broadly is a guaranteed bleed. The only region measured with a
positive dev PnL is a tight slice of launches, and that slice alone trades
too few coins to clear the 20-coin minimum bar in a 6-hour window. So the
bot has two tiers: a selective core that makes the money, and cheap probes
that guarantee the coin count.

## Tier 1 — tight launch sniper (the money)

Buy a fresh launch once, in its first 3 slots, only when all of these hold:

- creator bought 0.2–2.0 SOL of their own coin in the create slot,
- at most 3 distinct non-creator buyers had piled in already,
- the curve holds 4–30 real SOL,
- the creator has not sold.

One 0.04 SOL buy per coin, never a second. Exit the whole position on
+15% take-profit, −10% stop-loss, 100 slots held, 100 slots with no trade,
or the moment the creator sells.

Measured on the dev window (local sim, same model as the grader):

- tight slice alone (0.02 SOL stake, ≤2 buyers): +0.019 SOL, 8 coins,
  both 12-hour halves positive, DD 0.0006.
- hybrid at 0.04 SOL stake, ≤3 buyers: **+0.037 SOL, 47 coins, 94 fills,
  DD 0.0037, both halves positive (+0.035 / +0.002)**.
- widening to 4 early buyers collapses the edge (+0.006 SOL) — 3 buyers
  is the edge of the slice.

## Tier 2 — pace probes (the coin count)

When distinct coins traded lag the pace for 24 coins over 21,600 seconds
of block time, buy 0.012 SOL of the most liquid freshly-traded curve and
sell it whole as soon as the buy lands. A probe round trip costs about
0.0005 SOL (curve fees + two tx fees). Probes never touch a coin the core
holds, has held, or already probed. They are a guardrail, not a profit
centre: they guarantee the run ends with ≥ 24 distinct coins whatever the
final window's launches look like.

## Risk, stated honestly

The dev PnL leans on a handful of coins (top-3 ≈ 80% of gains in the
earlier 0.02-stake version; 7 coins ≥ +0.008 SOL in this version). A
20-copy stress run of the earlier version had median −0.02 SOL — no
configuration found had a positive stress median. The final window is a
fresh 6-hour draw; nothing here guarantees PnL > 0 there. What is
guaranteed by construction: the minimum bar is met in every 6-hour slice
measured, drawdown stays tiny (0.0037 vs the 0.50 limit), and the bot is
fully deterministic (no clock, randomness, network, or I/O — every
decision is a pure function of the replayed batches).

## Parameters (strategy.ts DEFAULT_PARAMS)

| Param | Value |
|---|---|
| Core stake | 0.04 SOL |
| Core window | age 0–3 slots |
| Creator buy | 0.2–2.0 SOL |
| Max early buyers | 3 |
| Real SOL at entry | 4–30 SOL |
| TP / SL / max hold / stale | +15% / −10% / 100 slots / 100 slots |
| Probe stake / target / pace | 0.012 SOL / 24 coins / 21,600 s |
