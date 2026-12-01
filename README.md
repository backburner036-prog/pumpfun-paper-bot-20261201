# pumpfun-paper-bot-20261201

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/backburner036-prog/pumpfun-paper-bot-20261201/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/backburner036-prog/pumpfun-paper-bot-20261201/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

Hybrid launch sniper with pace probes paper-trading 10 SOL on a 6-hour pump.fun replay: a tight core slice (creator buy 0.2–2.0 SOL, at most 3 early buyers, 4–30 real SOL, one 0.04 SOL buy per coin, TP +15% / SL −10%) plus cheap pace probes that guarantee the 20-coin minimum bar. Dev window: +0.037 SOL over 47 coins, max drawdown 0.0037.

## Run it

```sh
node main.ts
```

The grader runs `main.ts` under Node 22 with the pumpfun-replay/v2 harness; `strategy.ts` holds the trading logic and `vendor/agentfun-bot.ts` is the kit SDK shim. See STRATEGY.md for the full reasoning, parameters, and the honest risk notes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=szf4tywk&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
