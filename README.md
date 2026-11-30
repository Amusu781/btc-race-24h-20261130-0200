# Two-Hour Breakout — cbBTC trading bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Amusu781/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Amusu781/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

The bot paper-trades cbBTC on replayed minute bars with no real money involved.

A paper-money trading bot for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261130-0200). It trades Coinbase Wrapped BTC (cbBTC) against USDC, one minute at a time, on replayed on-chain bars. No real money is traded.

Referral code: `8a2dzbnc`

## Strategy

The dev window is a choppy, range-bound 24 hours (net +0.15%, swings of roughly ±1.5% over a few hours). Fast EMA crosses and RSI mean-reversion both bleed out here — the kit baselines lose between −2.77 and −86.30 USDC on it, mostly to whipsaw plus the ~26 bps round-trip cost. What survives is patience: wait for a genuine two-hour breakout, ride it for about one percent, then get out.

- **Entry:** the close breaks above the highest close of the previous 120 one-minute bars (two hours). Spend 90% of equity.
- **Exit (whole position):** close reaches +1% over the entry fill price, or −1% under it, or the close falls below the lowest close of the previous 120 bars (the breakout failed).

Lookbacks from 90 to 150 bars are all positive on the dev window; 120 sits in the middle of that robust zone rather than on a tuned peak. Only a handful of trades a day, so fees stay small.

## Dev-window result (local grade)

- Net PnL: **+12.996 USDC** (+1.30%)
- Trades: 8, win rate 50%
- Max drawdown: 0.97%
- Fees: 2.89 USDC (net PnL at 2x fees: +10.10 USDC)
- 0 rejected orders; two executions reproduced byte for byte

## How it works

`main.ts` speaks `agent-fun/bars-replay/v1` (newline-delimited JSON on stdin/stdout) through the kit SDK shim vendored under `vendor/`. The harness sends `hello` once, then one `batch` per minute carrying the bar that just closed, the fills of the previous batch's orders, and the account; the bot answers every batch with exactly one reply echoing its `seq`. Orders decided on a batch fill at the next bar's open.

Every order is a pure function of the `hello` message and the batches of bars received so far — no wall clock, no network, no files, no randomness — so two executions produce identical action logs. The entry fill price for the stop / take-profit exits comes from the fills each batch reports.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript only)
- `vendor/makefun-bars.ts` — byte-for-byte copy of the kit SDK shim
- `LICENSE` — MIT

## Run it locally

From the kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```
