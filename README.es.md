# Hyperliquid Breakout Bot

[English](README.md) · **Español**

Bot de trading de futuros perpetuos para [Hyperliquid](https://hyperliquid.xyz) basado en reglas, escrito en TypeScript, con controles de riesgo fijados en el código y un motor de backtesting que incluye comisiones, slippage y funding.

**Resultado:** construí la capa de ejecución, la validé en la testnet y después hice un backtest de la estrategia sobre ~2,3 años de datos. **La estrategia no superó los criterios de validación que definí de antemano, así que decidí no operarla con plata real.** Este repositorio documenta el proceso completo, incluida esa decisión.

> Proyecto educativo. No es asesoramiento financiero.

---

## Por qué reglas y no "que la IA decida"

Muchos proyectos de código abierto dejan que un LLM tome las decisiones de trading. Elegí reglas determinísticas a propósito:

- **Se pueden probar:** un LLM no se puede evaluar honestamente con datos históricos, porque ya vio esos datos durante su entrenamiento.
- **Sin costo por operación:** el bot no hace llamadas a APIs de IA mientras corre.
- **Auditables:** cada decisión se puede rastrear hasta una regla.

## Funcionalidades

**Ejecución (Hyperliquid, con [`@nktkas/hyperliquid`](https://github.com/nktkas/hyperliquid))**
- Apertura de posiciones con stop loss obligatorio en el exchange. Si la orden de stop falla, la posición se cierra en el momento.
- Estado de la cuenta: saldo, posiciones y órdenes abiertas.
- Botón de pánico: cancela todas las órdenes y cierra todas las posiciones.
- Registro de cada operación en CSV.

**Seguridad y controles de riesgo (aplicados en el código; no se pueden configurar por encima de los topes)**
- Usa una **billetera de API (agente)** de Hyperliquid: puede operar, pero **no puede retirar fondos**.
- Testnet por defecto. Para operar en la red real hay que habilitarlo explícitamente.
- Apalancamiento máximo 5x, pérdida máxima por operación del 10% del saldo, como mucho 2 posiciones abiertas.
- Cortes por saldo: deja de operar por encima o por debajo de los umbrales configurados.

**Motor de backtesting**
- Descarga velas públicas de 4 h y el historial horario de funding desde la API de Hyperliquid, con caché local.
- Estrategia: ruptura de canal de Donchian (long y short), stop basado en ATR, salida por el canal opuesto y tamaño de posición según riesgo fijo.
- **Sin sesgo de anticipación:** las señales se evalúan al cierre de la vela y se ejecutan en la apertura de la siguiente.
- Costos realistas: comisión taker (0,045%) y slippage (0,05%) por lado, más funding horario mientras hay posición abierta.
- División dentro de muestra / fuera de muestra (60/40).
- Grilla de robustez de parámetros (12 variantes), para detectar resultados que dependen de una sola combinación "afortunada".
- Veredicto automático contra cinco criterios definidos de antemano.
- Motor verificado con casos calculados a mano (momento de entrada, stops, gaps, comisiones, funding y conciliación contable).

## Resultados del backtest

Período: agosto 2024 – diciembre 2026, velas de 4 h, capital inicial USD 100, 2% de riesgo por operación, apalancamiento máximo 3x.

| | BTC | ETH |
|---|---|---|
| Retorno total | -3,3% | +21,9% |
| Comprar y mantener, mismo período | -19,3% | -43,2% |
| Caída máxima | -37,1% | -28,5% |
| Operaciones | 149 | 146 |
| Porcentaje de aciertos | 29% | 24% |
| Factor de beneficio | 0,98 | 1,11 |
| Retorno fuera de muestra | +19,0% | +13,2% |
| Factor de beneficio fuera de muestra | 1,22 | 1,13 |
| Variantes con retorno positivo | 5/12 | 12/12 |
| **Veredicto** | ❌ No pasa | ❌ No pasa |

**Interpretación**
- **BTC:** sin ventaja (factor de beneficio ≈ 1). Perdió 18,8% durante la suba de 2024–25 y solo ganó durante la caída de 2026, así que el resultado depende de un único tipo de mercado.
- **ETH:** una ventaja débil pero consistente (positiva en todas las variantes de parámetros). Sin embargo, el margen es demasiado chico: las comisiones y el funding se llevaron cerca de un tercio de la ganancia bruta, y un 24% de aciertos implica rachas largas de pérdidas.
- Decidí **no** quedarme con la combinación de parámetros que mejor rindió después de ver los resultados, porque eso sería sobreajuste.

## Estructura del proyecto

```
src/
  config.ts      Configuración y reglas de riesgo (lee el .env)
  hl.ts          Cliente de Hyperliquid, datos de mercado y estado de la cuenta
  trading.ts     Ejecución de órdenes: abrir con stop, cerrar todo
  log.ts         Registro de operaciones en CSV
  scripts/       Comandos (estado, orden de prueba, cerrar todo)
  backtest/
    data.ts      Descarga de velas y funding con caché
    engine.ts    Motor de backtest
    metrics.ts   Retorno, caída máxima, Sharpe, factor de beneficio, etc.
    run.ts       Reporte: período completo, dentro/fuera de muestra, robustez, veredicto
```

## Uso

Requisitos: Node.js 22.12 o superior.

```bash
npm install
cp .env.example .env     # completá la clave de la billetera de API y tu dirección principal
npm run estado           # estado de la cuenta (solo lectura)
npm run prueba           # orden de prueba chica con stop (solo testnet)
npm run cerrar           # cancela todas las órdenes y cierra todas las posiciones
npm run backtest         # corre el backtest (datos públicos, no necesita claves)
npm run verificar        # chequeo de tipos
```

Nunca subas tu `.env` a un repositorio. Usá una billetera de API, nunca la clave privada ni la frase semilla de tu billetera principal.

Guías paso a paso: [LEEME.md](LEEME.md) (instalación en Windows y primera orden) y [LEEME-BACKTEST.md](LEEME-BACKTEST.md).

## Qué aprendí

- Construir la infraestructura es la parte fácil. Demostrar que hay una ventaja es la difícil.
- Los costos importan: con cuentas chicas, las comisiones y el funding deciden si una ventaja débil sobrevive.
- Definir los criterios de aprobación **antes** de ver los resultados es lo que hace útil a un backtest.
- Seguridad de billeteras en la práctica: billeteras de agente sin permiso de retiro, testnet primero y habilitación explícita de la red real.

## Tecnologías

TypeScript (strict), Node.js, `@nktkas/hyperliquid`, `viem`, `tsx`.

## Licencia

MIT
