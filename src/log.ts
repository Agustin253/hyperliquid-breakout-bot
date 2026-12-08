// Registro de operaciones en trades.csv (se abre con Excel o Google Sheets).
import { appendFileSync, existsSync, writeFileSync } from "node:fs";

const FILE = "trades.csv";
const HEADER = "fecha,red,accion,activo,lado,tamano,precio,apalancamiento,stop,saldo,motivo\n";

export interface TradeRecord {
  network: string;
  action: "OPEN" | "CLOSE";
  coin: string;
  side: "long" | "short";
  size: string;
  price: number;
  leverage: number;
  stop: number | null;
  equity: number;
  reason: string;
}

export function logTrade(t: TradeRecord): void {
  if (!existsSync(FILE)) writeFileSync(FILE, HEADER);
  const reason = `"${t.reason.replaceAll('"', "'")}"`;
  const row = [
    new Date().toISOString(),
    t.network,
    t.action,
    t.coin,
    t.side,
    t.size,
    t.price,
    t.leverage,
    t.stop ?? "",
    t.equity.toFixed(2),
    reason,
  ].join(",");
  appendFileSync(FILE, row + "\n");
}
