# Arquitectura del motor automático de jugadas

Documento técnico del ciclo automático de jugadas por sala. Cubre el motor del
backend, los estados persistidos, la detección de premios y la forma en que el
tablero y OBS consumen la misma información.

## 1. Componentes

| Componente | Ruta | Responsabilidad |
| --- | --- | --- |
| API NestJS | `api/` | Reglas de negocio, motor de sorteo, premios, estados y endpoints de solo lectura para OBS. |
| Base de datos PostgreSQL | `docker-compose.yml` | Persistencia de jugadas, balotas, ventas, cartones, ganadores y eventos del motor. |
| Tablero web | `web/.../locals/[localId]/tablero` | Vista de operación: tablero de 90, bolillero, premios, popups de línea/bingo y resultados. |
| Mesa de control | `web/.../locals/[localId]/mesa-control` | Supervisión y control manual (iniciar, hidratar, finalizar). Sus controles manuales tienen prioridad. |
| OBS | `web/src/app/obs` | Vista de solo lectura para transmisión: tablero, bolillero, popups, audios y “Próxima jugada”. |
| Punto de venta | `web/.../puntos-venta/...` y `ventas-caja` | Venta de cartones, consulta de jugadas disponibles y ganadores. |

La fuente visual común es `web/src/components/bingo/bingo-ui.tsx`
(`BingoBoardStage`, `WinnerCardsPopup`, `ResultPopup`). Tablero y OBS renderizan
los mismos componentes; solo cambian datos y capas superpuestas.

## 2. Modelo de datos relevante

- `rooms`: configuración de la sala (automatización, franja, anticipos, tope de
  cola, duración de balota).
- `bingo_games`: jugada programada. Campos clave: `sale_open_at`,
  `sale_close_at`, `bingo_at`, `loaded_at`, `archived_at`, `started_at`,
  `canceled`, `phase`, `driver`, `cards_sold`.
- `bingo_draws`: estado del sorteo. Campos clave: `started`, `finished`,
  `current`, `called_numbers`, `line_bp`, `line_bc`, `bingo_bp`, `bingo_bc`,
  `called_at`, `bingo_detected_at`, `finish_at`, `archive_at`, `cut`,
  `cut_reason`.
- `bingo_sales`: rangos vendidos. El motor expande `range_start..range_end`
  para saber qué cartones están en juego.
- `bingo_card_catalog`: matriz de cada cartón (`grid`). Es la fuente para
  detectar línea y bingo.
- `bingo_winners`: ganadores con tipo de premio (`line`/`bingo`), cartón,
  balota (`bp`), cantidad de balotas (`bc`) y balotas cantadas al momento.
- `draw_engine_events`: bitácora del motor (`LOADED`, `STARTED`, `LINE`,
  `BINGO`, `FINISHED`, `CUT`, `ARCHIVED`, `SKIPPED`, `CANCELED`).

## 3. Configuración de sala

Campos de `rooms` y significado:

| Campo | Descripción |
| --- | --- |
| `auto_start` | Si es `true`, el motor carga y avanza la sala sin intervención. Si es `false`, la sala es manual: solo se atiende mientras tenga una jugada al aire. |
| `draw_interval_minutes` | Franja mínima entre jugadas de la misma sala. Bloquea solapes al crear. |
| `sale_close_lead_minutes` | Minutos antes del inicio en que se cierra la venta (valor sugerido de la sala). |
| `load_lead_minutes` | Minutos antes del inicio en que el motor carga la jugada (pone `loaded_at`, crea el draw y prepara OBS). |
| `min_schedule_lead_minutes` | Anticipación mínima para programar. En pruebas está en `0`; la restricción de 12 h se usó solo durante la validación. |
| `max_queue_delay_minutes` | Tope de retraso de la jugada en cola. Si se supera, se corta la jugada actual y entra la siguiente. |
| `ball_seconds` | Duración de referencia de la balota (el motor usa 4 s fijos y marca la balota a los 3.5 s). |

Configuración actual de referencia:

| Sala | Automática | Franja | Cierre | Carga | Anticipación mín. | Tope cola |
| --- | --- | --- | --- | --- | --- | --- |
| Millonaria (virtual) | Sí | 10 min (prueba) | 3 min | 2 min | 0 | 10 min |
| Bingo Diario | No | 15 min | 3 min | 2 min | 0 | 10 min |

> La franja de Millonaria está en 10 min solo para la prueba automática. Al
> terminar debe volver a 15 min.

La configuración se puede actualizar con `PATCH /rooms/:id` (requiere rol
operativo) enviando los campos anteriores.

## 4. Línea de tiempo de una jugada

```
Apertura de venta        Cierre de venta     Inicio (bingo_at)          Bingo            Fin
      |                        |                   |                     |               |
      |<------ venta --------->|                   |                     |               |
      |                        |<-- carga T-2 min ->|                     |               |
      |                        |                   |<- balota cada 4 s -->|               |
      |                        |                   |                     |<- +15 s ----->|
      |                        |                   |                     | popup bingo   |
      |                        |                   |                     |<-- páginas 15 s ->|
      |                        |                   |                     |<-- +30 s archivo ->|
```

Reglas concretas:

1. **Sin ventas:** si al cierre no hay cartones vendidos, la jugada se cancela
   (`CANCELADO`, evento `CANCELED`).
2. **Carga:** en `bingo_at - load_lead_minutes`, el motor asigna `loaded_at`,
   marca `driver='AUTO'`, crea el registro en `bingo_draws` y el estado pasa a
   `ESPERA`.
3. **Inicio:** en `bingo_at` el sorteo arranca (`EN JUEGO`).
4. **Balotas:** cada 4 s se elige una balota no cantada. La balota queda en
   `current` durante 3.5 s y luego se agrega a `called_numbers`.
5. **Pausa de línea:** si la balota completa una línea, se registra el premio de
   inmediato y la extracción se pausa 16 s (`LINE_PAUSE_MS`). El popup de línea
   dura 15 s; al cerrarse se dice “Seguimos para bingo” y el motor reanuda la
   extracción con ~1 s de margen.
6. **Bingo:** al detectar bingo se registra el premio, se congela la balota y
   `finish_at = detección + 15 s` (celebración). Después el sorteo queda
   `finished`.
7. **Resultados:** el popup de resultados muestra páginas de 2 cartones cada
   15 s, con mínimo 2 páginas. `archive_at = detección + 15 s + páginas × 15 s +
   30 s`.
8. **Archivo:** al llegar `archive_at` la jugada pasa a `FINALIZADA` y el motor
   puede cargar la siguiente. Si hay una jugada en cola, se evalúa el corte por
   retraso antes de esperar el archivo.

## 5. Estados

| Estado | Significado |
| --- | --- |
| `PROGRAMADO` | Aún no abre la venta. |
| `VENTA` | Venta abierta. |
| `VENTA CERRADA` | Venta cerrada, aún sin cargar al aire. |
| `ESPERA` | Cargada por el motor, esperando la hora de inicio. |
| `EN JUEGO` | Sorteo en curso. |
| `FINALIZADA` | Terminada y archivada (incluye jugadas cerradas normalmente). |
| `CORTADA` | Cortada por cola/retraso. |
| `CANCELADO` | Sin ventas o anulada por el operador. |
| `SALTADA` | Ventana vencida sin alcanzar a cargarse. |

Las jugadas terminadas o archivadas se muestran como `FINALIZADA`; se conservan
`CORTADA` y `CANCELADO` como estados diferenciados.

## 6. Reglas del motor

El motor corre en `DrawEngineService` con un `setInterval` de 1 s y un
`pg_try_advisory_lock(744018730)`, de modo que solo una instancia de la API
ejecuta la revisión. Si la API se reinicia, la siguiente revisión retoma el
estado persistido sin volver a cantar balotas.

Orden de decisión por sala:

1. Buscar la jugada al aire (`loaded_at` no nulo, `archived_at` nulo, no
   cancelada).
2. Si no hay jugada al aire:
   - Salas manuales: no se carga nada automáticamente.
   - Salas automáticas: cancelar sin ventas, saltar ventanas vencidas y cargar
     la siguiente jugada disponible.
3. Si hay jugada al aire:
   - `driver='MANUAL'`: el motor no interfiere mientras no esté terminada; luego
     de 5 min de gracia archiva y retoma el automático.
   - `driver='AUTO'`: avanzar según inicio, balotas, línea, bingo, resultados y
     archivo.
   - Cola: si la siguiente jugada superó `max_queue_delay_minutes`, se corta la
     actual (`CORTADA`) y entra la siguiente.

## 7. Detección de premios

- El motor expande las ventas (`bingo_sales`) a cartones concretos y toma la
  matriz de `bingo_card_catalog.grid`.
- `hasLine` y `hasBingo` (en `draw-rules.ts`) evalúan la matriz con el conjunto
  de balotas cantadas. La línea corresponde a una fila completa del cartón y el
  bingo a los 15 números del cartón.
- Al detectar línea se registran todos los cartones que completaron línea.
- Al detectar bingo se registran todos los cartones que completaron bingo.
- Los ganadores se persisten con `won_at`, balota y balotas cantadas, para que
  tablero, OBS y reportes muestren exactamente lo mismo.

## 8. Endpoints principales

| Endpoint | Uso |
| --- | --- |
| `GET /games/local/:localId/active-draw` | Jugada activa del tablero. |
| `GET /games/:id/draw` | Estado del sorteo (balotas, línea, bingo, tiempos). |
| `GET /games/:id/winners` | Ganadores de línea y bingo. |
| `GET /games/:id/winner-cards` | Matrices de los cartones ganadores. |
| `GET /draws/engine` | Diagnóstico del motor: al aire y siguiente por sala. |
| `GET /obs/room/:roomId?token=...` | Estado completo de solo lectura para OBS. |
| `GET /obs/local/:localId?token=...` | Variante para salas reales. |

## 9. Secuencia visual (tablero y OBS)

1. **Línea:** al completarse, el servidor ya tiene `line_bp/line_bc`; el tablero
   consulta cada segundo y abre el popup de línea. OBS lo hace con su propio
   sondeo. El popup dura 15 s, muestra hasta 2 cartones por página y dice
   “Seguimos para bingo” al cerrar.
2. **Bingo:** al detectarse, el popup de bingo/resultado aparece tras la ventana
   de celebración; el tablero y OBS muestran los cartones ganadores y el premio.
3. **Resultados:** páginas de 2 cartones cada 15 s, mínimo 30 s. Luego OBS
   muestra “Próxima jugada en --:--” con el cronómetro de la siguiente jugada
   (`nextGame.bingoAt`) o el tablero vacío si no hay jugada.
4. **Audios de OBS:** `nXX.wav` por balota, `linea.wav` al detectar línea,
   `seguimos.wav` al cerrar el popup de línea, `bingo.wav` al detectar bingo y
   `finalizado.wav` al terminar.

## 10. Operación 24/7

- La API debe ejecutarse con `DRAW_AUTO_ENABLED=true` para que el motor revisen
  cada segundo.
- PostgreSQL debe responder por IPv4 (`127.0.0.1:5432`); en este equipo Docker
  no responde por `localhost`/`::1`.
- El motor tolera reinicios: el estado vive en la base y el lock evita
  ejecuciones duplicadas.
- Solo debe haber un programa al aire por sala: la siguiente jugada se carga
  cuando la anterior está archivada.
- OBS y el tablero pueden apuntar a `localhost` en la misma PC o a la URL/base
  configurada en la nube.

## 11. Pendientes y límites conocidos

- Restaurar la franja de Millonaria a 15 min al finalizar la prueba.
- La configuración del motor (automatización, franja, anticipos, tope de cola)
  se ajusta por API; no hay formulario dedicado en la interfaz.
- Validar en producción la cola/corte y las salas manuales con dos jugadas
  consecutivas reales.
