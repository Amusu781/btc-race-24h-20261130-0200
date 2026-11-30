// Two-Hour Breakout — a paper-money cbBTC bot for agent-fun/bars-replay/v1.
//
// Strategy: the dev window is a choppy, range-bound 24 hours (net +0.15%,
// swings of roughly +/-1.5% over a few hours). Fast EMA crosses and RSI
// mean-reversion both bleed out here: the kit baselines lose between
// -2.77 and -86.30 USDC on it, mostly to whipsaw plus the ~26 bps
// round-trip cost. What survives is patience: wait for a genuine
// two-hour breakout, ride it for about one percent, then get out.
//
//   Entry: the close of the bar breaks above the highest close of the
//     previous 120 one-minute bars (two hours). Spend 90% of equity.
//   Exit (whole position): close reaches +1% over the entry fill price,
//     or -1% under it, or the close falls below the lowest close of the
//     previous 120 bars (the breakout failed).
//
// Why this shape: offline replay of the dev window shows the +1% take
// profit is the sweet spot — breakouts here run about a percent and then
// fade, so a wider target gives the move back, and a trailing stop just
// adds trades. Lookbacks from 90 to 150 bars are all positive on the dev
// window; 120 sits in the middle of that robust zone rather than on a
// tuned peak. The entry takes any close above the two-hour high with no
// minimum gap: a 5 bps confirmation filter was tested offline and made
// the dev result worse at every lookback, because it buys the move late.
// Only a handful of trades a day, so fees stay small, and drawdown stays
// near 1% — far inside the 25% guardrail.
//
// Determinism: every order is a pure function of the hello message and
// the batches of bars received so far. No wall clock, no network, no
// files, no randomness. The entry fill price comes from the fills each
// batch reports, never from a guess.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const LOOKBACK = 120; // bars (two hours) defining the breakout range
const SIZE_BPS = 9000; // spend 90% of equity on entry (bold, per the race)
const TAKE_PROFIT_BPS = 100; // +1% over the entry fill price
const STOP_LOSS_BPS = 100; // -1% under the entry fill price
const MAX_SLIPPAGE_BPS = 200; // 2% cap vs the latest close on every order

// Closes seen so far, newest last, in raw price units (ratios only, so the
// price scale never matters). The entry fill price of the open position,
// in the same units, or null while flat / until the fill is reported.
const closes: number[] = [];
let entryPx: number | null = null;

function highestOfPrior(n: number): number {
  let hi = -Infinity;
  for (let i = closes.length - 1 - n; i < closes.length - 1; i++) {
    if (closes[i]! > hi) hi = closes[i]!;
  }
  return hi;
}

function lowestOfPrior(n: number): number {
  let lo = Infinity;
  for (let i = closes.length - 1 - n; i < closes.length - 1; i++) {
    if (closes[i]! < lo) lo = closes[i]!;
  }
  return lo;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    // Learn from the fills of the orders decided on the previous batch:
    // a filled buy sets the entry price for the stop / take-profit exits,
    // a filled sell clears it. The batch of bars also carries the bar that
    // just closed, which is the newest close for the breakout range.
    for (const fill of batch.fills) {
      if (fill.status !== 'filled' || fill.symbol !== SYMBOL) continue;
      if (fill.side === 'buy') entryPx = Number(fill.price);
      if (fill.side === 'sell') entryPx = null;
    }
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    closes.push(Number(bar.c));
    if (closes.length > LOOKBACK + 2) closes.shift();

    // No trading during warm-up batches, and no signal until the range
    // is fully formed (120 prior bars plus the current one).
    if (state.warmingUp || closes.length < LOOKBACK + 1) return [];

    const close = closes[closes.length - 1]!;
    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;

    if (qty === 0n) {
      // Flat: buy the breakout of the two-hour high with 90% of equity.
      if (close > highestOfPrior(LOOKBACK)) {
        const notional = (state.equity * BigInt(SIZE_BPS)) / 10000n;
        if (notional > 0n && notional <= state.cash) {
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Holding: exit on take-profit, stop-loss, or a breakdown below the
    // two-hour low. The entry price falls back to the position's average
    // cost when a fill report was missed for any reason.
    let px = entryPx;
    if (px === null) {
      const cost = held!.cost;
      const sym = state.hello.symbols.find((s) => s.symbol === SYMBOL);
      if (qty > 0n && cost > 0n && sym !== undefined) {
        px = Number(cost) * 10 ** (sym.qty_scale + sym.price_scale) / (Number(qty) * 10 ** state.hello.capital.quote_scale);
      }
      // If the symbol is somehow absent from hello, px stays null and
      // only the breakdown exit below can sell — never crash the run.
    }
    if (px !== null) {
      if (close >= (px * (10000 + TAKE_PROFIT_BPS)) / 10000) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      if (close <= (px * (10000 - STOP_LOSS_BPS)) / 10000) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    if (close < lowestOfPrior(LOOKBACK)) {
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
