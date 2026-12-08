// npm run cerrar → botón de pánico: cancela órdenes y cierra todas las posiciones.
import { closeAll } from "../trading.js";

await closeAll("cierre manual");
console.log("Hecho.");
