// Configuración del bot: lee el archivo .env y valida todo antes de operar.
import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Falta la variable ${name} en el archivo .env (mirá .env.example).`);
  }
  return value;
}

function isHex(value: string, length: number): boolean {
  return new RegExp(`^0x[0-9a-fA-F]{${length}}$`).test(value);
}

const agentKey = required("AGENT_PRIVATE_KEY");
const masterAddress = required("MASTER_ADDRESS");

if (!isHex(agentKey, 64)) {
  throw new Error("AGENT_PRIVATE_KEY tiene que empezar con 0x y tener 64 caracteres hexadecimales.");
}
if (!isHex(masterAddress, 40)) {
  throw new Error("MASTER_ADDRESS tiene que ser una dirección 0x de 40 caracteres hexadecimales.");
}

const network = (process.env.NETWORK ?? "testnet").trim().toLowerCase();
if (network !== "testnet" && network !== "mainnet") {
  throw new Error('NETWORK tiene que ser "testnet" o "mainnet".');
}

// Candado: para operar con plata real hay que habilitarlo explícitamente.
if (network === "mainnet" && process.env.ALLOW_MAINNET !== "SI_ENTIENDO_EL_RIESGO") {
  throw new Error(
    'Para usar mainnet tenés que poner ALLOW_MAINNET=SI_ENTIENDO_EL_RIESGO en el .env. ' +
      "Primero probá todo en testnet.",
  );
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} tiene que ser un número.`);
  return value;
}

export const config = {
  agentKey: agentKey as `0x${string}`,
  masterAddress: masterAddress as `0x${string}`,
  isTestnet: network === "testnet",
  network,
} as const;

// Reglas de riesgo. Están escritas acá para que el bot NO pueda saltearlas.
export const risk = {
  /** Apalancamiento máximo permitido. Tope duro: 5x. */
  maxLeverage: Math.min(num("MAX_LEVERAGE", 5), 5),
  /** Pérdida máxima por operación, como fracción del saldo (0.10 = 10%). Tope duro: 10%. */
  maxLossPerTrade: Math.min(num("MAX_LOSS_PER_TRADE", 0.1), 0.1),
  /** Máximo de posiciones abiertas a la vez. */
  maxOpenPositions: Math.min(num("MAX_OPEN_POSITIONS", 2), 2),
  /** Si el saldo llega a este valor, se cierra todo y se frena (objetivo cumplido). */
  takeProfitEquity: num("STOP_AT_EQUITY_HIGH", 200),
  /** Si el saldo baja a este valor, se cierra todo y se frena. */
  stopLossEquity: num("STOP_AT_EQUITY_LOW", 40),
} as const;
