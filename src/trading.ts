// Operaciones: abrir con stop obligatorio, cerrar todo. Todas pasan por las reglas de riesgo.
import { config, risk } from "./config.js";
import { exchange, getAccount, getAsset, getMid, info, px, sz } from "./hl.js";
import { logTrade } from "./log.js";

/** Hyperliquid no acepta órdenes de menos de 10 USD de valor. */
const MIN_NOTIONAL_USD = 10;
/** Margen de precio para que una orden "a mercado" se ejecute al instante. */
const SLIPPAGE = 0.01;

export interface OpenParams {
  coin: string;
  side: "long" | "short";
  /** Valor de la posición en USD (no el margen). */
  notionalUsd: number;
  leverage: number;
  /** Distancia del stop en fracción del precio (0.02 = 2%). */
  stopDistance: number;
  reason: string;
}

export async function openWithStop(p: OpenParams): Promise<void> {
  const asset = await getAsset(p.coin);
  const account = await getAccount();
  const mid = await getMid(p.coin);

  // ---- Reglas de riesgo (si alguna falla, no se opera) ----
  if (p.leverage < 1 || p.leverage > risk.maxLeverage || p.leverage > asset.maxLeverage) {
    throw new Error(`Apalancamiento ${p.leverage}x no permitido (máximo ${risk.maxLeverage}x).`);
  }
  if (p.stopDistance <= 0 || p.stopDistance >= 1 / p.leverage) {
    throw new Error("El stop tiene que estar a una distancia > 0 y antes del precio de liquidación.");
  }
  if (account.positions.length >= risk.maxOpenPositions) {
    throw new Error(`Ya hay ${account.positions.length} posiciones abiertas (máximo ${risk.maxOpenPositions}).`);
  }
  if (account.positions.some((pos) => pos.coin === p.coin)) {
    throw new Error(`Ya hay una posición abierta en ${p.coin}.`);
  }
  if (p.notionalUsd < MIN_NOTIONAL_USD) {
    throw new Error(`La orden tiene que valer al menos ${MIN_NOTIONAL_USD} USD.`);
  }
  const marginNeeded = p.notionalUsd / p.leverage;
  if (marginNeeded > account.withdrawable) {
    throw new Error(
      `No alcanza el saldo: hace falta ${marginNeeded.toFixed(2)} USD de margen y hay ` +
        `${account.withdrawable.toFixed(2)} disponibles.`,
    );
  }
  const maxLoss = p.notionalUsd * p.stopDistance;
  if (maxLoss > account.equity * risk.maxLossPerTrade) {
    throw new Error(
      `Si toca el stop perderías ${maxLoss.toFixed(2)} USD, más del ` +
        `${risk.maxLossPerTrade * 100}% del saldo (${account.equity.toFixed(2)} USD).`,
    );
  }

  const isBuy = p.side === "long";
  const size = sz(p.notionalUsd / mid, asset);

  // 1) Fijar apalancamiento (margen aislado: una posición no arrastra a la otra).
  await exchange.updateLeverage({ asset: asset.index, isCross: false, leverage: p.leverage });

  // 2) Entrada "a mercado": orden límite agresiva que se ejecuta o se cancela al instante.
  const entryLimit = px(isBuy ? mid * (1 + SLIPPAGE) : mid * (1 - SLIPPAGE), asset);
  const entry = await exchange.order({
    orders: [{ a: asset.index, b: isBuy, p: entryLimit, s: size, r: false, t: { limit: { tif: "Ioc" } } }],
    grouping: "na",
  });
  const status = entry.response.data.statuses[0];
  if (!status || typeof status !== "object" || !("filled" in status)) {
    throw new Error(`La entrada no se ejecutó: ${JSON.stringify(status)}`);
  }
  const fillPx = Number(status.filled.avgPx);
  const filledSize = status.filled.totalSz;
  console.log(`✅ Entrada ${p.side} ${filledSize} ${p.coin} a ${fillPx}`);

  // 3) Stop loss inmediato en el exchange (protege aunque el bot o la PC se apaguen).
  const stopPrice = isBuy ? fillPx * (1 - p.stopDistance) : fillPx * (1 + p.stopDistance);
  const stopLimit = isBuy ? stopPrice * (1 - SLIPPAGE) : stopPrice * (1 + SLIPPAGE);
  try {
    await exchange.order({
      orders: [{
        a: asset.index,
        b: !isBuy,
        p: px(stopLimit, asset),
        s: filledSize,
        r: true, // solo reduce: nunca abre una posición nueva
        t: { trigger: { isMarket: true, triggerPx: px(stopPrice, asset), tpsl: "sl" } },
      }],
      grouping: "na",
    });
    console.log(`🛡️  Stop loss puesto en ${px(stopPrice, asset)}`);
  } catch (error) {
    // Sin stop no se queda abierta: se cierra al toque.
    console.error("❌ No se pudo poner el stop. Cerrando la posición por seguridad.", error);
    await closeAll("no se pudo poner el stop");
    throw error;
  }

  logTrade({
    network: config.network,
    action: "OPEN",
    coin: p.coin,
    side: p.side,
    size: filledSize,
    price: fillPx,
    leverage: p.leverage,
    stop: Number(px(stopPrice, asset)),
    equity: account.equity,
    reason: p.reason,
  });
}

/** Cancela todas las órdenes abiertas y cierra todas las posiciones a mercado. */
export async function closeAll(reason: string): Promise<void> {
  const openOrders = await info.openOrders({ user: config.masterAddress });
  if (openOrders.length > 0) {
    const cancels = await Promise.all(
      openOrders.map(async (o) => ({ a: (await getAsset(o.coin)).index, o: o.oid })),
    );
    await exchange.cancel({ cancels });
    console.log(`🧹 ${cancels.length} órdenes canceladas`);
  }

  const account = await getAccount();
  for (const pos of account.positions) {
    const asset = await getAsset(pos.coin);
    const mid = await getMid(pos.coin);
    const isBuy = pos.size < 0; // para cerrar un short hay que comprar
    const limit = px(isBuy ? mid * (1 + SLIPPAGE * 2) : mid * (1 - SLIPPAGE * 2), asset);
    const result = await exchange.order({
      orders: [{
        a: asset.index,
        b: isBuy,
        p: limit,
        s: sz(Math.abs(pos.size), asset),
        r: true,
        t: { limit: { tif: "Ioc" } },
      }],
      grouping: "na",
    });
    const status = result.response.data.statuses[0];
    const closePx = status && typeof status === "object" && "filled" in status ? Number(status.filled.avgPx) : mid;
    console.log(`🔒 Cerrada ${pos.coin} (${pos.size > 0 ? "long" : "short"}) a ${closePx}`);
    logTrade({
      network: config.network,
      action: "CLOSE",
      coin: pos.coin,
      side: pos.size > 0 ? "long" : "short",
      size: String(Math.abs(pos.size)),
      price: closePx,
      leverage: pos.leverage,
      stop: null,
      equity: account.equity,
      reason,
    });
  }
  if (account.positions.length === 0) console.log("No había posiciones abiertas.");
}
