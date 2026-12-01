// pumpfun-paper-bot-20261201 — hybrid launch sniper + pace probes.
// Entry point the grader runs (`node /bot/main.ts`). Trading logic lives in
// strategy.ts; the SDK shim is the kit's sdk/ts/agentfun-bot.ts, vendored
// byte for byte (sha256 dd9f86475243e2855bb296ede50289c2f53d76e5f39604945b577da1ed8e76ee).

import { runBot } from "./vendor/agentfun-bot.ts";
import { createStrategy, DEFAULT_PARAMS } from "./strategy.ts";

await runBot(createStrategy(DEFAULT_PARAMS));
