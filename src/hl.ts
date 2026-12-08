// Conexión con Hyperliquid y funciones de ayuda para leer el mercado y la cuenta.
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { formatPrice, formatSize } from "@nktkas/hyperliquid/utils";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "./config.js";

const transport = new HttpTransport({ isTestnet: config.isTestnet });

/** Cliente de lectura (precios, saldos, posiciones). No necesita claves. */
export const info = new InfoClient({ transport });

/**
 * Cliente para operar. Firma con la billetera de API (agente):
 * puede abrir y cerrar órdenes, pero NO puede retirar fondos.
 */
export const exchange = new ExchangeClient({
  transport,
  wallet: privateKeyToAccount(config.agentKey),
});

export interface AssetInfo {
  /** Índice del activo, que Hyperliquid usa en las órdenes. */
  index: number;
  name: string;
  szDecimals: number;
  maxLeverage: number;
}

let metaCache: AssetInfo[] | undefined;

export async function getAsset(coin: string): Promise<AssetInfo> {
  if (!metaCache) {
    const meta = await info.meta();
    metaCache = meta.universe.map((u, index) => ({
      index,
      name: u.name,
      szDecimals: u.szDecimals,
      maxLeverage: u.maxLeverage,
    }));
  }
  const asset = metaCache.find((a) => a.name === coin);
  if (!asset) throw new Error(`No existe el mercado ${coin} en ${config.network}.`);
  return asset;
}

export async function getMid(coin: string): Promise<number> {
  const mids = await info.allMids();
  const mid = mids[coin];
  if (mid === undefined) throw new Error(`No hay precio para ${coin}.`);
  return Number(mid);
}

export interface Position {
  coin: string;
  /** Tamaño con signo: positivo = long, negativo = short. */
  size: number;
  entryPx: number;
  unrealizedPnl: number;
  liquidationPx: number | null;
  leverage: number;
}

export interface AccountState {
  /** Valor total de la cuenta de perps (incluye ganancias/pérdidas abiertas). */
  equity: number;
  withdrawable: number;
  /** USDC en la cuenta spot (a veces los depósitos quedan ahí). */
  spotUsdc: number;
  positions: Position[];
}

export async function getAccount(): Promise<AccountState> {
  const [perps, spot] = await Promise.all([
    info.clearinghouseState({ user: config.masterAddress }),
    info.spotClearinghouseState({ user: config.masterAddress }),
  ]);
  const positions: Position[] = perps.assetPositions
    .map((p) => p.position)
    .filter((p) => Number(p.szi) !== 0)
    .map((p) => ({
      coin: p.coin,
      size: Number(p.szi),
      entryPx: Number(p.entryPx),
      unrealizedPnl: Number(p.unrealizedPnl),
      liquidationPx: p.liquidationPx === null ? null : Number(p.liquidationPx),
      leverage: Number(p.leverage.value),
    }));
  const usdc = spot.balances.find((b) => b.coin === "USDC");
  return {
    equity: Number(perps.marginSummary.accountValue),
    withdrawable: Number(perps.withdrawable),
    spotUsdc: usdc ? Number(usdc.total) : 0,
    positions,
  };
}

export function px(price: number, asset: AssetInfo): string {
  return formatPrice(price, asset.szDecimals, "perp");
}

export function sz(size: number, asset: AssetInfo): string {
  return formatSize(size, asset.szDecimals);
}
