// npm run estado → muestra saldo, posiciones y órdenes abiertas. No opera.
import { config, risk } from "../config.js";
import { getAccount, getMid, info } from "../hl.js";

const account = await getAccount();
const btc = await getMid("BTC");
const openOrders = await info.openOrders({ user: config.masterAddress });

console.log(`\nRed: ${config.network.toUpperCase()}   Cuenta: ${config.masterAddress}`);
console.log(`Precio BTC: ${btc}`);
console.log(`Saldo perps: ${account.equity.toFixed(2)} USD (disponible: ${account.withdrawable.toFixed(2)})`);
if (account.spotUsdc > 0) {
  console.log(`USDC en spot: ${account.spotUsdc.toFixed(2)} (si el saldo perps está en 0, pasalo a perps desde la web)`);
}
console.log(`Reglas: máx ${risk.maxLeverage}x · pérdida máx por operación ${risk.maxLossPerTrade * 100}% · ` +
  `frena en ${risk.takeProfitEquity} / ${risk.stopLossEquity} USD`);

if (account.positions.length === 0) {
  console.log("\nSin posiciones abiertas.");
} else {
  console.log("\nPosiciones:");
  for (const p of account.positions) {
    console.log(
      `  ${p.coin} ${p.size > 0 ? "LONG" : "SHORT"} ${Math.abs(p.size)} @ ${p.entryPx} · ` +
        `PnL ${p.unrealizedPnl.toFixed(2)} USD · ${p.leverage}x · liquidación ${p.liquidationPx ?? "-"}`,
    );
  }
}
console.log(`\nÓrdenes abiertas (incluye stops): ${openOrders.length}`);
for (const o of openOrders) console.log(`  ${o.coin} ${o.side === "B" ? "compra" : "venta"} ${o.sz} @ ${o.limitPx}`);
