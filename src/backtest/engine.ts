// Motor de backtest: estrategia de ruptura de canal (estilo "Turtle") con stop por ATR.
//
// Reglas (todas se evalúan al CIERRE de una vela y se ejecutan en la APERTURA de la siguiente,
// así el backtest nunca usa información del futuro):
//  - Entrada long: el cierre supera el máximo de las últimas `entryLookback` velas.
//  - Entrada short (si allowShort): el cierre perfora el mínimo de las últimas `entryLookback` velas.
//  - Stop inicial: entrada ± stopAtr × ATR. Se chequea dentro de cada vela con el máximo/mínimo.
//  - Salida por canal: el cierre perfora el mínimo (long) / supera el máximo (short)
//    de las últimas `exitLookback` velas.
//  - Tamaño: se arriesga `riskPerTrade` del capital hasta el stop, con tope de apalancamiento.
//  - Costos: comisión taker y slippage en cada lado, y funding cada hora mientras hay posición.
import type { Candle, FundingPoint } from "./data.js";

export interface Params {
  entryLookback: number;
  exitLookback: number;
  atrPeriod: number;
  stopAtr: number;
  riskPerTrade: number;
  maxLeverage: number;
  /** Comisión por lado (taker de Hyperliquid: 0,045%). */
  feeRate: number;
  /** Slippage estimado por lado. */
  slippage: number;
  allowShort: boolean;
  /** Orden mínima de Hyperliquid en USD. */
  minNotional: number;
}

export const DEFAULT_PARAMS: Params = {
  entryLookback: 20,
  exitLookback: 10,
  atrPeriod: 14,
  stopAtr: 2,
  riskPerTrade: 0.02,
  maxLeverage: 3,
  feeRate: 0.00045,
  slippage: 0.0005,
  allowShort: true,
  minNotional: 10,
};

export type Side = "long" | "short";
export type ExitReason = "stop" | "canal" | "fin de datos";

export interface Trade {
  side: Side;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  size: number;
  stop: number;
  grossPnl: number;
  fees: number;
  funding: number;
  netPnl: number;
  /** Resultado en múltiplos del riesgo inicial (1R = lo que se arriesgaba hasta el stop). */
  r: number;
  reason: ExitReason;
  equityAfter: number;
}

export interface EquityPoint {
  t: number;
  equity: number;
}

export interface BacktestResult {
  trades: Trade[];
  equity: EquityPoint[];
  startEquity: number;
  /** Velas con posición abierta / velas totales. */
  exposure: number;
  skippedSmall: number;
}

interface Position {
  side: Side;
  entryTime: number;
  entryPrice: number;
  size: number;
  stop: number;
  riskUsd: number;
  fees: number;
  funding: number;
}

/** ATR de Wilder; atr[i] usa velas hasta i inclusive. */
export function computeAtr(candles: Candle[], period: number): number[] {
  const atr = new Array<number>(candles.length).fill(NaN);
  let sum = 0;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].c;
    const tr = Math.max(c.h - c.l, Math.abs(c.h - prevClose), Math.abs(c.l - prevClose));
    if (i <= period) {
      sum += tr;
      if (i === period) atr[i] = sum / period;
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
    }
  }
  return atr;
}

/** Suma las tasas de funding horarias que caen dentro de cada vela. */
export function fundingPerCandle(candles: Candle[], funding: FundingPoint[], intervalMs: number): number[] {
  const out = new Array<number>(candles.length).fill(0);
  let j = 0;
  for (let i = 0; i < candles.length; i++) {
    const start = candles[i].t;
    const end = start + intervalMs;
    while (j < funding.length && funding[j].t < start) j++;
    let k = j;
    while (k < funding.length && funding[k].t < end) {
      out[i] += funding[k].rate;
      k++;
    }
  }
  return out;
}

function highest(candles: Candle[], from: number, to: number): number {
  let m = -Infinity;
  for (let i = from; i < to; i++) m = Math.max(m, candles[i].h);
  return m;
}

function lowest(candles: Candle[], from: number, to: number): number {
  let m = Infinity;
  for (let i = from; i < to; i++) m = Math.min(m, candles[i].l);
  return m;
}

/**
 * Corre el backtest entre las velas [startIdx, endIdx).
 * Las velas anteriores a startIdx se usan solo para calcular canales y ATR (calentamiento).
 */
export function runBacktest(
  candles: Candle[],
  fundingRates: number[],
  p: Params,
  startEquity: number,
  startIdx = 0,
  endIdx = candles.length,
): BacktestResult {
  const atr = computeAtr(candles, p.atrPeriod);
  const warmup = Math.max(p.entryLookback, p.exitLookback, p.atrPeriod + 1);
  const first = Math.max(startIdx, warmup);

  let cash = startEquity;
  let pos: Position | null = null;
  let pendingEntry: Side | null = null;
  let pendingExit = false;
  let barsInMarket = 0;
  let skippedSmall = 0;
  const trades: Trade[] = [];
  const equity: EquityPoint[] = [];

  const closePosition = (time: number, rawPrice: number, reason: ExitReason) => {
    if (!pos) return;
    const dir = pos.side === "long" ? 1 : -1;
    const price = rawPrice * (1 - dir * p.slippage);
    const exitFee = pos.size * price * p.feeRate;
    const gross = dir * (price - pos.entryPrice) * pos.size;
    cash += gross - exitFee;
    const fees = pos.fees + exitFee;
    const net = gross - fees - pos.funding;
    trades.push({
      side: pos.side,
      entryTime: pos.entryTime,
      exitTime: time,
      entryPrice: pos.entryPrice,
      exitPrice: price,
      size: pos.size,
      stop: pos.stop,
      grossPnl: gross,
      fees,
      funding: pos.funding,
      netPnl: net,
      r: pos.riskUsd > 0 ? net / pos.riskUsd : 0,
      reason,
      equityAfter: cash,
    });
    pos = null;
  };

  for (let i = first; i < endIdx; i++) {
    const k = candles[i];

    // 1) Ejecutar en la apertura lo que se decidió al cierre anterior.
    if (pendingExit && pos) {
      closePosition(k.t, k.o, "canal");
    }
    pendingExit = false;

    if (pendingEntry && !pos && cash > 0) {
      const side = pendingEntry;
      const dir = side === "long" ? 1 : -1;
      const entry = k.o * (1 + dir * p.slippage);
      const stopDist = p.stopAtr * atr[i - 1];
      if (Number.isFinite(stopDist) && stopDist > 0) {
        const stop = entry - dir * stopDist;
        let size = (cash * p.riskPerTrade) / stopDist;
        size = Math.min(size, (cash * p.maxLeverage) / entry);
        const notional = size * entry;
        if (notional >= p.minNotional) {
          const fee = notional * p.feeRate;
          cash -= fee;
          pos = {
            side,
            entryTime: k.t,
            entryPrice: entry,
            size,
            stop,
            riskUsd: size * stopDist,
            fees: fee,
            funding: 0,
          };
        } else {
          skippedSmall++;
        }
      }
    }
    pendingEntry = null;

    // 2) Durante la vela: ¿tocó el stop?
    if (pos) {
      const current: Position = pos;
      if (current.side === "long" && k.l <= current.stop) {
        closePosition(k.t, Math.min(k.o, current.stop), "stop");
      } else if (current.side === "short" && k.h >= current.stop) {
        closePosition(k.t, Math.max(k.o, current.stop), "stop");
      }
    }

    // 3) Funding de las horas de esta vela.
    if (pos) {
      const current: Position = pos;
      const dir = current.side === "long" ? 1 : -1;
      const pay = dir * current.size * k.c * fundingRates[i];
      cash -= pay;
      current.funding += pay;
      barsInMarket++;
    }

    // 4) Al cierre: señales para la próxima vela.
    if (pos) {
      const current: Position = pos;
      if (current.side === "long" && k.c < lowest(candles, i - p.exitLookback, i)) pendingExit = true;
      if (current.side === "short" && k.c > highest(candles, i - p.exitLookback, i)) pendingExit = true;
    } else {
      if (k.c > highest(candles, i - p.entryLookback, i)) pendingEntry = "long";
      else if (p.allowShort && k.c < lowest(candles, i - p.entryLookback, i)) pendingEntry = "short";
    }

    // 5) Valor de la cuenta a precio de cierre.
    let mark = cash;
    if (pos) {
      const current: Position = pos;
      const dir = current.side === "long" ? 1 : -1;
      mark += dir * (k.c - current.entryPrice) * current.size;
    }
    equity.push({ t: k.t, equity: mark });
    if (mark <= 0) break;
  }

  if (pos && endIdx > first) {
    const last = candles[Math.min(endIdx, candles.length) - 1];
    closePosition(last.t, last.c, "fin de datos");
    equity[equity.length - 1] = { t: last.t, equity: cash };
  }

  const bars = Math.max(1, Math.min(endIdx, candles.length) - first);
  return { trades, equity, startEquity, exposure: barsInMarket / bars, skippedSmall };
}
