// Descarga de datos históricos desde la API pública de Hyperliquid (red real).
// No usa claves ni la billetera: son datos de mercado públicos.
// Guarda una copia en la carpeta "data" para no descargar todo cada vez.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const API = "https://api.hyperliquid.xyz/info";
const CACHE_DIR = "data";
const CACHE_HOURS = 12;

export interface Candle {
  /** Hora de apertura de la vela (ms). */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface FundingPoint {
  t: number;
  /** Tasa de funding horaria (positiva = los long pagan a los short). */
  rate: number;
}

export interface MarketData {
  coin: string;
  interval: string;
  intervalMs: number;
  candles: Candle[];
  funding: FundingPoint[];
  fetchedAt: number;
}

export const INTERVAL_MS: Record<string, number> = {
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post<T>(body: unknown): Promise<T> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    let res: Response;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (attempt === 5) throw new Error(`No se pudo conectar con Hyperliquid: ${String(err)}`);
      await sleep(1000 * attempt);
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 || res.status >= 500) {
      await sleep(1500 * attempt);
      continue;
    }
    throw new Error(`Hyperliquid respondió ${res.status}: ${await res.text()}`);
  }
  throw new Error("Hyperliquid no respondió después de varios intentos.");
}

interface RawCandle {
  t: number;
  T: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

async function fetchCandles(coin: string, interval: string, startTime: number): Promise<Candle[]> {
  const step = INTERVAL_MS[interval];
  if (!step) throw new Error(`Intervalo no soportado: ${interval}`);
  const now = Date.now();
  const byTime = new Map<number, Candle>();
  let cursor = startTime;

  // Hyperliquid devuelve como mucho unas 5000 velas por pedido: se pide por tramos.
  for (let guard = 0; guard < 50; guard++) {
    const raw = await post<RawCandle[]>({
      type: "candleSnapshot",
      req: { coin, interval, startTime: cursor, endTime: now },
    });
    if (raw.length === 0) break;
    let last = cursor;
    for (const k of raw) {
      // Solo velas cerradas.
      if (k.T > now) continue;
      byTime.set(k.t, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v });
      last = Math.max(last, k.t);
    }
    const next = last + step;
    if (next <= cursor || next + step > now) break;
    cursor = next;
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

interface RawFunding {
  coin: string;
  fundingRate: string;
  time: number;
}

async function fetchFunding(coin: string, startTime: number): Promise<FundingPoint[]> {
  const now = Date.now();
  const byTime = new Map<number, FundingPoint>();
  let cursor = startTime;
  // Hasta 500 registros por pedido (uno por hora).
  for (let guard = 0; guard < 400; guard++) {
    const raw = await post<RawFunding[]>({ type: "fundingHistory", coin, startTime: cursor, endTime: now });
    if (raw.length === 0) break;
    let last = cursor;
    for (const f of raw) {
      byTime.set(f.time, { t: f.time, rate: +f.fundingRate });
      last = Math.max(last, f.time);
    }
    if (last + 1 <= cursor || raw.length < 2) break;
    cursor = last + 1;
    if (guard % 10 === 9) process.stdout.write(".");
    await sleep(150);
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

export async function loadMarketData(
  coin: string,
  interval: string,
  days: number,
  refresh: boolean,
): Promise<MarketData> {
  const file = `${CACHE_DIR}/${coin}-${interval}.json`;
  if (!refresh && existsSync(file)) {
    const cached = JSON.parse(readFileSync(file, "utf8")) as MarketData;
    const ageHours = (Date.now() - cached.fetchedAt) / 3_600_000;
    if (ageHours < CACHE_HOURS && cached.candles.length > 0) {
      console.log(`📦 ${coin}: usando datos guardados (${cached.candles.length} velas).`);
      return cached;
    }
  }

  const start = Date.now() - days * 86_400_000;
  process.stdout.write(`⬇️  ${coin}: descargando velas ${interval}... `);
  const candles = await fetchCandles(coin, interval, start);
  console.log(`${candles.length} velas.`);
  if (candles.length === 0) throw new Error(`No llegaron velas para ${coin}.`);

  process.stdout.write(`⬇️  ${coin}: descargando historial de funding`);
  const funding = await fetchFunding(coin, candles[0].t);
  console.log(` ${funding.length} registros.`);

  const data: MarketData = {
    coin,
    interval,
    intervalMs: INTERVAL_MS[interval],
    candles,
    funding,
    fetchedAt: Date.now(),
  };
  if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR);
  writeFileSync(file, JSON.stringify(data));
  return data;
}
