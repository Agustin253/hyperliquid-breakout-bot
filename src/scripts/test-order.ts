// npm run prueba → abre un long chico en BTC (~12 USD, 2x) con stop al 2%.
// Sirve para comprobar que todo funciona. Después cerralo con: npm run cerrar
import { config } from "../config.js";
import { openWithStop } from "../trading.js";

if (!config.isTestnet) {
  console.error("Este script de prueba solo corre en testnet.");
  process.exit(1);
}

await openWithStop({
  coin: "BTC",
  side: "long",
  notionalUsd: 12,
  leverage: 2,
  stopDistance: 0.02,
  reason: "orden de prueba",
});
console.log("\nListo. Mirala con: npm run estado   ·   Cerrala con: npm run cerrar");
