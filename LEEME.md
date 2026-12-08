# Bot de perps en Hyperliquid — Fase 1 (testnet)

En esta fase el bot **no decide nada solo**. Sirve para comprobar que la conexión, las órdenes y los stops
funcionan, con dinero de prueba. La estrategia automática viene en la fase 2.

## Qué hace cada comando

| Comando | Qué hace |
|---|---|
| `npm run estado` | Muestra saldo, posiciones y órdenes abiertas. No opera. |
| `npm run prueba` | Abre un long chico en BTC (~12 USD, 2x) con stop al 2%. Solo en testnet. |
| `npm run cerrar` | Botón de pánico: cancela órdenes y cierra todas las posiciones. |
| `npm run verificar` | Revisa que el código compile. |

Cada operación queda anotada en `trades.csv` (se abre con Excel).

## Reglas de seguridad que el código no deja saltear

- Apalancamiento máximo **5x**, pérdida máxima por operación **10%** del saldo, máximo **2** posiciones.
- Toda entrada lleva **stop loss puesto en el exchange**. Si el stop falla, la posición se cierra al instante.
- Usa una **billetera de API**: puede operar pero **no puede retirar fondos**.
- Para usar plata real (mainnet) hay que destrabarlo a propósito en el `.env`.

---

## Paso a paso en Windows

### 1. Instalar Node.js
1. Bajá la versión **LTS** desde https://nodejs.org (tiene que ser 22.12 o más nueva) e instalala con las opciones por defecto.
2. Abrí **PowerShell** y escribí `node -v`. Tiene que mostrar `v22.12` o mayor.

### 2. Preparar el proyecto
1. Descomprimí el zip en una carpeta, por ejemplo `C:\bots\hl-bot`.
2. En el Explorador, entrá a la carpeta, hacé clic en la barra de dirección, escribí `powershell` y Enter.
3. Escribí `npm install` y esperá que termine.

### 3. Billetera principal
1. Instalá la extensión **Phantom** en Chrome y creá una **billetera nueva**, solo para esto.
2. Copiá su dirección de **Ethereum** (empieza con `0x`). Esa es tu `MASTER_ADDRESS`.
3. **La frase semilla no se la das a nadie ni la ponés en ningún archivo.**

### 4. Activar la cuenta (requisito de Hyperliquid para usar la testnet)
Hyperliquid solo regala USDC de prueba a direcciones **activadas en la red real**:
1. Conseguí al menos **5 USDC en la red Arbitrum** en esa billetera, más un poco de **ETH en Arbitrum** para la comisión.
2. Entrá a https://app.hyperliquid.xyz, conectá Phantom y depositá esos USDC.
   *(Esos 5 USD quedan en tu cuenta real. Después los podés usar en la fase 3 o retirarlos.)*

### 5. Pedir los USDC de prueba
1. Entrá a https://app.hyperliquid-testnet.xyz y conectá la misma billetera.
2. Buscá la opción del **faucet / Drip** y pedí los 1.000 USDC de prueba (se puede una sola vez por dirección).

### 6. Crear la billetera de API (en testnet)
1. En https://app.hyperliquid-testnet.xyz abrí el menú **More → API**.
2. Generá una billetera de API, autorizala con Phantom y **copiá la clave privada**: se muestra una sola vez.
   Esa es tu `AGENT_PRIVATE_KEY`.

### 7. Configurar el `.env`
1. Copiá `.env.example` y renombrá la copia a `.env`.
2. Abrilo con el Bloc de notas y completá `AGENT_PRIVATE_KEY` y `MASTER_ADDRESS`. Dejá `NETWORK=testnet`.

### 8. Probar
```
npm run estado     → tiene que mostrar ~1000 USD de saldo
npm run prueba     → abre el long de prueba con stop
npm run estado     → vas a ver la posición y el stop entre las órdenes abiertas
npm run cerrar     → la cierra
```
También lo podés ver en la web de testnet.

## Si algo falla
- **"Falta la variable…"** → revisá que el archivo se llame `.env` (no `.env.txt`) y esté completo.
- **Saldo perps en 0 pero aparece USDC en spot** → en la web, pasá los USDC de spot a perps (Transfer).
- **Error de firma o de "user/agent"** → la billetera de API no está autorizada o es de otra red. Generala de nuevo en testnet.
- Cualquier otro error: copiá el mensaje completo y pasámelo.
