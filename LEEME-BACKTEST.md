# Backtest (fase 1.5)

Simula la estrategia de ruptura de canal sobre ~2,5 años de velas de 4 horas de BTC y ETH,
con comisiones, slippage y funding. **No opera ni usa tus claves**: solo baja datos públicos
de Hyperliquid y hace cuentas.

## Instalar (una sola vez)

En PowerShell, dentro de `C:\bots\hl-bot`:

```
Expand-Archive -Path "$HOME\Downloads\hl-backtest.zip" -DestinationPath C:\bots\hl-bot -Force
npm pkg set "scripts.backtest=tsx src/backtest/run.ts"
npm run verificar
```

`npm run verificar` no tiene que mostrar errores.

## Usar

```
npm run backtest
```

- La primera vez baja los datos (1–3 minutos). Quedan guardados en la carpeta `data` por 12 horas.
- `npm run backtest -- --refrescar` vuelve a bajarlos.
- `npm run backtest -- SOL` prueba otra moneda.

## Qué mirar

- **Fuera de muestra:** el último 40% del período. Es la prueba más honesta.
- **Caída máxima:** la peor racha desde un pico. Preguntate si la aguantarías con plata real.
- **Robustez:** si solo gana con una combinación de parámetros, es suerte, no una ventaja.
- **Veredicto:** cinco controles. Si alguno falla, no se pasa a plata real con esta estrategia.

El detalle de cada operación y la curva de capital quedan en la carpeta `resultados` (se abren con Excel).
