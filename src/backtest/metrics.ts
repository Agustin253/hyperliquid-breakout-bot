// Métricas del backtest.
import type { BacktestResult } from "./engine.js";
import type { Candle } from "./data.js";

export interface Metrics {
  startEquity: number;
  endEquity: number;
  totalReturn: number;
  cagr: number;
  maxDrawdown: number;
  sharpe: number;
  trades: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number;
  avgR: number;
  fees: number;
  funding: number;
  exposure: number;
  buyHold: number;
  years: number;
}

export function computeMetrics(
  res: BacktestResult,
  candles: Candle[],
  intervalMs: number,
): Metrics {
  const eq = res.equity;
  const start = res.startEquity;
  const end = eq.length ? eq[eq.length - 1].equity : start;
  const years = eq.length ? (eq[eq.length - 1].t - eq[0].t + intervalMs) / (365 * 86_400_000) : 0;

  let peak = start;
  let maxDd = 0;
  const rets: number[] = [];
  let prev = start;
  for (const p of eq) {
    peak = Math.max(peak, p.equity);
    maxDd = Math.max(maxDd, peak > 0 ? (peak - p.equity) / peak : 0);
    rets.push(prev > 0 ? p.equity / prev - 1 : 0);
    prev = p.equity;
  }
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  const periodsPerYear = (365 * 86_400_000) / intervalMs;
  const sharpe = variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(periodsPerYear) : 0;

  const wins = res.trades.filter((t) => t.netPnl > 0);
  const losses = res.trades.filter((t) => t.netPnl <= 0);
  const grossWin = wins.reduce((a, t) => a + t.netPnl, 0);
  const grossLoss = -losses.reduce((a, t) => a + t.netPnl, 0);

  // Comprar y mantener en el mismo período (referencia, sin costos).
  let buyHold = 0;
  if (eq.length) {
    const firstIdx = candles.findIndex((c) => c.t === eq[0].t);
    const lastIdx = candles.findIndex((c) => c.t === eq[eq.length - 1].t);
    if (firstIdx >= 0 && lastIdx >= 0) buyHold = candles[lastIdx].c / candles[firstIdx].o - 1;
  }

  const totalReturn = end / start - 1;
  return {
    startEquity: start,
    endEquity: end,
    totalReturn,
    cagr: years > 0 && end > 0 ? (end / start) ** (1 / years) - 1 : -1,
    maxDrawdown: maxDd,
    sharpe,
    trades: res.trades.length,
    winRate: res.trades.length ? wins.length / res.trades.length : 0,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    avgR: res.trades.length ? res.trades.reduce((a, t) => a + t.r, 0) / res.trades.length : 0,
    fees: res.trades.reduce((a, t) => a + t.fees, 0),
    funding: res.trades.reduce((a, t) => a + t.funding, 0),
    exposure: res.exposure,
    buyHold,
    years,
  };
}
