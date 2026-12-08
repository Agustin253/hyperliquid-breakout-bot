# Hyperliquid Breakout Bot

**English** · [Español](README.es.md)

A rules-based perpetual futures trading bot for [Hyperliquid](https://hyperliquid.xyz), written in TypeScript, with hard-coded risk controls and a backtesting engine that includes fees, slippage and funding.

**Outcome:** I built the execution layer, validated it on testnet, and then backtested the strategy on ~2.3 years of data. **The strategy did not pass the validation criteria I defined in advance, so I decided not to trade it with real money.** This repository documents the full process, including that decision.

> Educational project. Not financial advice. Code comments and some docs are in Spanish.

---

## Why rules instead of "AI decides"

Many open-source projects let an LLM make trading decisions. I deliberately chose deterministic rules:

- **Testable:** an LLM cannot be honestly backtested on historical data, because it has already seen that data during training.
- **No per-trade cost:** the bot makes no AI API calls while running.
- **Auditable:** every decision can be traced to a rule.

## Features

**Execution (Hyperliquid, via [`@nktkas/hyperliquid`](https://github.com/nktkas/hyperliquid))**
- Open positions with a mandatory exchange-side stop loss. If the stop order fails, the position is closed immediately.
- Account status: equity, positions, open orders.
- Panic button: cancel all orders and close all positions.
- Every trade logged to CSV.

**Security and risk controls (enforced in code, not configurable above the caps)**
- Uses a Hyperliquid **API (agent) wallet**: it can trade but **cannot withdraw funds**.
- Testnet by default. Mainnet requires an explicit opt-in flag.
- Max leverage 5x, max loss per trade 10% of equity, max 2 open positions.
- Equity circuit breakers: stops trading above or below configured thresholds.

**Backtesting engine**
- Downloads public 4h candles and hourly funding history from the Hyperliquid API, with local caching.
- Strategy: Donchian channel breakout (long and short), ATR-based stop, opposite-channel exit, fixed-fractional risk sizing.
- **No look-ahead bias:** signals are evaluated at the candle close and executed at the next candle open.
- Realistic costs: taker fee (0.045%), slippage (0.05%) per side, and hourly funding while a position is open.
- In-sample / out-of-sample split (60/40).
- Parameter robustness grid (12 variants), to detect results that depend on one "lucky" parameter set.
- Automatic verdict against five pre-defined criteria.
- Engine verified with hand-calculated test cases (entry timing, stops, gaps, fees, funding and accounting reconciliation).

## Backtest results

Period: Aug 2024 – Dec 2026, 4h candles, USD 100 starting capital, 2% risk per trade, max 3x leverage.

| | BTC | ETH |
|---|---|---|
| Total return | -3.3% | +21.9% |
| Buy & hold, same period | -19.3% | -43.2% |
| Max drawdown | -37.1% | -28.5% |
| Trades | 149 | 146 |
| Win rate | 29% | 24% |
| Profit factor | 0.98 | 1.11 |
| Out-of-sample return | +19.0% | +13.2% |
| Out-of-sample profit factor | 1.22 | 1.13 |
| Robust variants (positive return) | 5/12 | 12/12 |
| **Verdict** | ❌ Fail | ❌ Fail |

**Interpretation**
- **BTC:** no edge (profit factor ≈ 1). It lost 18.8% during the 2024–25 bull market and only made money during the 2026 downtrend, so the result depends on a single market regime.
- **ETH:** a weak but consistent edge (positive in every parameter variant). However, the margin is too thin: fees and funding consumed about a third of gross profits, and a 24% win rate implies long losing streaks.
- I chose **not** to pick the best-performing parameter set after seeing the results, because that would be overfitting.

## Project structure

```
src/
  config.ts      Configuration and risk rules (reads .env)
  hl.ts          Hyperliquid client, market data and account state
  trading.ts     Order execution: open with stop, close all
  log.ts         Trade logging to CSV
  scripts/       CLI commands (status, test order, close all)
  backtest/
    data.ts      Candle and funding download with caching
    engine.ts    Backtest engine
    metrics.ts   Return, drawdown, Sharpe, profit factor, etc.
    run.ts       Report: full period, in/out-of-sample, robustness grid, verdict
```

## Usage

Requirements: Node.js 22.12+.

```bash
npm install
cp .env.example .env     # fill in the API wallet key and your main address
npm run estado           # account status (read-only)
npm run prueba           # small test order with stop (testnet only)
npm run cerrar           # cancel all orders and close all positions
npm run backtest         # run the backtest (public data, no keys needed)
npm run verificar        # type check
```

Never commit your `.env`. Use an API wallet, never your main wallet's private key or seed phrase.

Step-by-step guides (Spanish): [LEEME.md](LEEME.md) (Windows setup and first order) and [LEEME-BACKTEST.md](LEEME-BACKTEST.md).

## What I learned

- Building the infrastructure is the easy part. Proving an edge is the hard part.
- Costs matter: with small accounts, fees and funding decide whether a weak edge survives.
- Defining pass/fail criteria **before** looking at the results is what makes a backtest useful.
- Wallet security in practice: agent wallets with no withdrawal rights, testnet-first, explicit mainnet opt-in.

## Tech stack

TypeScript (strict), Node.js, `@nktkas/hyperliquid`, `viem`, `tsx`.

## License

MIT
