// npm run backtest                → BTC y ETH, velas de 4 horas, ~2,5 años
// npm run backtest -- SOL         → otras monedas (separadas por espacio)
// npm run backtest -- --refrescar → vuelve a descargar los datos aunque estén guardados
//
// No opera ni usa tus claves: solo baja datos públicos y simula.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { loadMarketData } from "./data.js";
import { DEFAULT_PARAMS, fundingPerCandle, runBacktest, type Params, type Trade } from "./engine.js";
import { computeMetrics, type Metrics } from "./metrics.js";

const INTERVAL = "4h";
const DAYS = 900;
const START_EQUITY = 100;
const IN_SAMPLE_SHARE = 0.6;
const OUT_DIR = "resultados";

const args = process.argv.slice(2);
const refresh = args.includes("--refrescar");
const coinsArg = args.filter((a) => !a.startsWith("--")).map((a) => a.toUpperCase());
const coins = coinsArg.length ? coinsArg : ["BTC", "ETH"];

const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `${x < 0 ? "-" : ""}USD ${Math.abs(x).toFixed(2)}`;
const num = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "∞");
const date = (t: number) => new Date(t).toISOString().slice(0, 10);
const csvNum = (x: number, d = 6) => x.toFixed(d).replace(".", ",");

function printMetrics(title: string, m: Metrics) {
  console.log(`\n  ${title}`);
  console.log(
    `    Capital: USD ${m.startEquity.toFixed(0)} → USD ${m.endEquity.toFixed(2)}  (${pct(m.totalReturn)}, ${pct(m.cagr)} anual)`,
  );
  console.log(`    Comprar y mantener en el mismo período: ${pct(m.buyHold)}`);
  console.log(`    Caída máxima: ${pct(-m.maxDrawdown)}   ·   Sharpe: ${num(m.sharpe)}`);
  console.log(
    `    Operaciones: ${m.trades}  ·  ganadoras ${(m.winRate * 100).toFixed(0)}%  ·  factor de beneficio ${num(m.profitFactor)}  ·  promedio ${num(m.avgR)}R`,
  );
  console.log(
    `    Ganancia media ${usd(m.avgWin)}  ·  pérdida media ${usd(m.avgLoss)}  ·  comisiones ${usd(m.fees)}  ·  funding ${usd(m.funding)}`,
  );
  console.log(`    Tiempo con posición abierta: ${(m.exposure * 100).toFixed(0)}%   (${m.years.toFixed(1)} años)`);
}

function writeTradesCsv(coin: string, trades: Trade[]) {
  const header = "lado;entrada;salida;precio_entrada;precio_salida;tamano;stop;resultado_bruto;comisiones;funding;resultado_neto;R;motivo;capital_despues";
  const rows = trades.map((t) =>
    [
      t.side,
      new Date(t.entryTime).toISOString().replace("T", " ").slice(0, 16),
      new Date(t.exitTime).toISOString().replace("T", " ").slice(0, 16),
      csvNum(t.entryPrice, 2),
      csvNum(t.exitPrice, 2),
      csvNum(t.size, 6),
      csvNum(t.stop, 2),
      csvNum(t.grossPnl, 4),
      csvNum(t.fees, 4),
      csvNum(t.funding, 4),
      csvNum(t.netPnl, 4),
      csvNum(t.r, 2),
      t.reason,
      csvNum(t.equityAfter, 2),
    ].join(";"),
  );
  writeFileSync(`${OUT_DIR}/operaciones-${coin}.csv`, "﻿" + [header, ...rows].join("\n") + "\n");
}

function writeEquityCsv(coin: string, points: { t: number; equity: number }[]) {
  const rows = points.map((p) => `${new Date(p.t).toISOString().replace("T", " ").slice(0, 16)};${csvNum(p.equity, 2)}`);
  writeFileSync(`${OUT_DIR}/capital-${coin}.csv`, "﻿" + ["fecha;capital", ...rows].join("\n") + "\n");
}

interface Verdict {
  ok: boolean;
  lines: string[];
}

function verdict(full: Metrics, outSample: Metrics, positiveCombos: number, totalCombos: number): Verdict {
  const checks: [boolean, string][] = [
    [outSample.totalReturn > 0, `Gana en el tramo que NO se usó para elegir reglas (fuera de muestra): ${pct(outSample.totalReturn)}`],
    [outSample.profitFactor >= 1.2, `Factor de beneficio fuera de muestra ≥ 1,2: ${num(outSample.profitFactor)}`],
    [full.maxDrawdown <= 0.35, `Caída máxima ≤ 35%: ${pct(-full.maxDrawdown)}`],
    [full.trades >= 30, `Al menos 30 operaciones (para que no sea suerte): ${full.trades}`],
    [positiveCombos >= Math.ceil(totalCombos * 2 / 3), `Robusta: gana con al menos 2/3 de las variantes de parámetros: ${positiveCombos}/${totalCombos}`],
  ];
  return {
    ok: checks.every(([ok]) => ok),
    lines: checks.map(([ok, text]) => `    ${ok ? "✅" : "❌"} ${text}`),
  };
}

async function main() {
  console.log("Backtest de ruptura de canal · velas de 4 h · capital inicial USD 100");
  console.log(
    `Reglas base: entra al romper el máximo/mínimo de ${DEFAULT_PARAMS.entryLookback} velas, stop a ${DEFAULT_PARAMS.stopAtr}×ATR, ` +
      `sale al perforar el canal de ${DEFAULT_PARAMS.exitLookback} velas, arriesga ${DEFAULT_PARAMS.riskPerTrade * 100}% por operación, ` +
      `máx ${DEFAULT_PARAMS.maxLeverage}x. Costos: comisión ${DEFAULT_PARAMS.feeRate * 100}% + slippage ${DEFAULT_PARAMS.slippage * 100}% por lado + funding.`,
  );
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR);

  const summary: string[] = [];

  for (const coin of coins) {
    console.log(`\n══════════════ ${coin} ══════════════`);
    const data = await loadMarketData(coin, INTERVAL, DAYS, refresh);
    const { candles } = data;
    const fr = fundingPerCandle(candles, data.funding, data.intervalMs);
    console.log(`Período: ${date(candles[0].t)} a ${date(candles[candles.length - 1].t)}`);

    const full = runBacktest(candles, fr, DEFAULT_PARAMS, START_EQUITY);
    const mFull = computeMetrics(full, candles, data.intervalMs);
    printMetrics("PERÍODO COMPLETO", mFull);

    const split = Math.floor(candles.length * IN_SAMPLE_SHARE);
    const inS = computeMetrics(runBacktest(candles, fr, DEFAULT_PARAMS, START_EQUITY, 0, split), candles, data.intervalMs);
    const outS = computeMetrics(runBacktest(candles, fr, DEFAULT_PARAMS, START_EQUITY, split), candles, data.intervalMs);
    printMetrics(`DENTRO DE MUESTRA (${date(candles[0].t)} a ${date(candles[split - 1].t)})`, inS);
    printMetrics(`FUERA DE MUESTRA (${date(candles[split].t)} a ${date(candles[candles.length - 1].t)})`, outS);

    // Robustez: ¿la idea funciona con parámetros parecidos o solo con uno "afortunado"?
    console.log("\n  ROBUSTEZ (período completo: retorno / caída máxima / operaciones)");
    const lookbacks = [10, 20, 40, 55];
    const stops = [1.5, 2, 3];
    console.log("    canal \\ stop" + stops.map((s) => `${s}×ATR`.padStart(24)).join(""));
    let positive = 0;
    for (const lb of lookbacks) {
      let line = `    ${String(lb).padStart(5)} velas `;
      for (const st of stops) {
        const params: Params = { ...DEFAULT_PARAMS, entryLookback: lb, exitLookback: Math.max(5, Math.round(lb / 2)), stopAtr: st };
        const m = computeMetrics(runBacktest(candles, fr, params, START_EQUITY), candles, data.intervalMs);
        if (m.totalReturn > 0) positive++;
        const mark = lb === DEFAULT_PARAMS.entryLookback && st === DEFAULT_PARAMS.stopAtr ? "*" : " ";
        line += `${mark}${pct(m.totalReturn)} / ${pct(-m.maxDrawdown)} / ${m.trades}`.padStart(24);
      }
      console.log(line);
    }
    console.log("    (* = reglas base)");

    const v = verdict(mFull, outS, positive, lookbacks.length * stops.length);
    console.log(`\n  VEREDICTO ${coin}: ${v.ok ? "✅ PASA" : "❌ NO PASA"}`);
    for (const l of v.lines) console.log(l);
    summary.push(`${coin}: ${v.ok ? "✅ pasa" : "❌ no pasa"} (fuera de muestra ${pct(outS.totalReturn)}, caída máx ${pct(-mFull.maxDrawdown)})`);

    writeTradesCsv(coin, full.trades);
    writeEquityCsv(coin, full.equity);
    if (full.skippedSmall > 0) {
      console.log(`  Nota: ${full.skippedSmall} señales no se tomaron por quedar debajo de la orden mínima de USD 10.`);
    }
  }

  console.log("\n══════════════ RESUMEN ══════════════");
  for (const s of summary) console.log("  " + s);
  console.log(`\nDetalle en la carpeta "${OUT_DIR}": operaciones-*.csv y capital-*.csv (se abren con Excel).`);
  console.log("Recordá: un backtest que pasa no garantiza ganancias futuras; uno que no pasa es motivo suficiente para no arriesgar plata.");
}

main().catch((err) => {
  console.error("\n❌ Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
