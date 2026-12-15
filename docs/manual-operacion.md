# Manual de operación

Guía práctica para operar el bingo con el motor automático por sala y la vista
de OBS. Para el detalle técnico ver
[`arquitectura-motor-jugadas.md`](./arquitectura-motor-jugadas.md).

## 1. Antes de empezar

1. Levantar PostgreSQL:
   ```powershell
   docker compose up -d
   ```
2. Levantar la API (debe tener `DRAW_AUTO_ENABLED=true`):
   ```powershell
   cd api; npm run start:dev
   ```
3. Levantar la web:
   ```powershell
   cd web; npm run dev
   ```
4. Verificar que la API responde y que el motor está encendido:
   - `http://localhost:3000/draws/engine` (con sesión iniciada) muestra
     `enabled: true` y el estado por sala.
   - La base debe apuntar a `127.0.0.1:5432` (Docker responde por IPv4).

## 2. Configuración de la sala

La sala automática (por ejemplo, **Millonaria**, virtual) se configura por API
con `PATCH /rooms/:id`. Campos:

- `autoStart`: `true` para que el motor cargue y avance solo.
- `drawIntervalMinutes`: franja entre jugadas (10 min en prueba, 15 min final).
- `saleCloseLeadMinutes`: minutos entre el cierre de venta y el inicio.
- `loadLeadMinutes`: minutos antes del inicio en que se carga la jugada.
- `minScheduleLeadMinutes`: anticipación mínima (hoy `0`; la restricción de 12 h
  fue solo para la validación).
- `maxQueueDelayMinutes`: tope de retraso antes de cortar la jugada actual.
- `ballSeconds`: referencia de duración de balota.

Las salas manuales (`autoStart=false`) no cargan ni cortan la siguiente jugada
por su cuenta; el operador las controla desde la mesa de control.

## 3. Crear una jugada

1. Entrar a **Organización → Administración operativa → Administrar jugadas** o
   a **Creación de bingo**.
2. Elegir la sala.
3. Completar nombre, valor del cartón, premio total, premio de línea, premio de
   bingo y modos de venta.
4. Definir **Apertura de venta**, **Cierre de venta** y **Hora de la jugada**.

Reglas:

- Apertura < cierre de venta < hora de la jugada.
- El cierre debe ser al menos `loadLeadMinutes` antes del inicio (2 min).
- No puede haber dos jugadas de la misma sala dentro de la franja
  (`drawIntervalMinutes`).
- Si la sala es automática y exige anticipación, la hora debe respetarla.

Mientras la venta esté abierta, la jugada aparece como `VENTA`. Si se cierra sin
cartones vendidos, el motor la cancela (`CANCELADO`).

## 4. Vender cartones

- El punto de venta muestra las jugadas disponibles de la fecha.
- La lista de jugadas se actualiza automáticamente cada 30 s.
- Los cartones vendidos alimentan `cards_sold`; el motor solo carga jugadas con
  ventas.
- Para operar 24/7 se recomienda dejar una jugada programada con su venta
  abierta y cerrar la venta antes del inicio.

## 5. Mesa de control

Ruta: `/organizations/:id/locals/:localId/mesa-control`.

- Muestra la jugada seleccionada, cartones, recaudo, balotas extraídas y
  restantes, premios de línea/bingo y el diagnóstico de cartones.
- **Jugadas disponibles:** permite seleccionar una jugada manualmente.
- **Iniciar:** arranca el sorteo con la cuenta regresiva de 5 segundos.
- **Parar / Reanudar:** control manual de la extracción.
- **Fin:** finaliza y archiva la jugada; el motor retoma el ciclo automático.
- **Limpiar selección:** libera la jugada seleccionada.
- **Abrir tablero:** abre la vista del tablero.
- Cuando una jugada es manual (`driver='MANUAL'`), el motor no la toca hasta que
  termine; el control manual siempre tiene prioridad.

## 6. Tablero

Ruta: `/organizations/:id/locals/:localId/tablero` (para la sala virtual:
`.../locals/virtual/tablero`).

- Muestra el tablero de 90, la balota actual, el bolillero, los premios y la
  sala; es la misma base visual que OBS.
- Al completarse una línea se abre el popup **PREMIO DE LÍNEA** durante 15 s,
  con 2 cartones por página si hay varios ganadores, y al cerrar se anuncia
  “Seguimos para bingo”.
- Al completarse el bingo se muestra el popup de resultado con los cartones y el
  premio; las páginas rotan cada 15 s.
- Si no hay jugada al aire muestra “Próxima jugada en --:--” y, en los últimos
  segundos antes del inicio, la cuenta regresiva “El bingo comienza en”.
- El tablero no necesita la mesa de control abierta para mostrar los premios.

## 7. OBS

URL con token de solo lectura:

```
http://localhost:3001/obs?room=ID_DE_SALA&token=TOKEN_OBS
```

En la misma PC se usa `localhost`; en la nube, la URL pública de la web y el
mismo formato. El token se configura en `api/.env` como `OBS_TOKEN`.

- OBS solo muestra el tablero: no permite iniciar, parar ni vender.
- Si no hay jugada al aire, muestra la próxima jugada con cronómetro; si no hay
  ninguna, el tablero queda vacío.
- Audios esperados en `web/public/audio/obs/`:
  - `n00.wav` … `n90.wav`: números.
  - `linea.wav`: premio de línea.
  - `seguimos.wav`: al cerrar el popup de línea, cuando se reanuda el sorteo.
  - `bingo.wav`: bingo.
  - `finalizado.wav`: fin de la jugada.
- Para la prueba automática se abren solo el tablero y OBS; la mesa de control
  puede quedar cerrada.

## 8. Secuencia de una jugada

1. Venta abierta (`VENTA`).
2. Cierre de venta y carga de la jugada (`ESPERA`).
3. A la hora, el motor inicia el sorteo (`EN JUEGO`).
4. Cada 4 s sale una balota; la balota actual se marca a los 3.5 s.
5. Al completar línea: se detiene la extracción, se anuncia el premio, el popup
   dura 15 s, se dice “Seguimos para bingo” y la extracción se reanuda.
6. Al completar bingo: se registra el premio y se muestra el resultado.
7. Resultados: páginas de 2 cartones cada 15 s (mínimo 30 s).
8. Archivo y paso a la siguiente jugada (`FINALIZADA`).

## 9. Estados que verá en la lista

| Estado | Qué significa |
| --- | --- |
| `PROGRAMADO` | Aún no abre la venta. |
| `VENTA` | Venta abierta. |
| `VENTA CERRADA` | Venta cerrada, sin cargar todavía. |
| `ESPERA` | Cargada, esperando la hora. |
| `EN JUEGO` | Sorteo en curso. |
| `FINALIZADA` | Terminada/archivada. |
| `CORTADA` | Cortada por retraso de la siguiente jugada. |
| `CANCELADO` | Sin ventas o anulada. |
| `SALTADA` | No alcanzó a cargarse en su ventana. |

## 10. Problemas comunes

- **OBS responde 401/403:** token incorrecto o `OBS_TOKEN` no configurado en la
  API.
- **OBS muestra una jugada vieja:** el motor la considera fuera de vigencia; se
  corrige al cargar/archivar la nueva jugada.
- **La jugada no se carga:** revisar que tenga ventas, que la sala sea
  automática y que la hora esté dentro de la ventana (`loadLeadMinutes` y
  `maxQueueDelayMinutes`).
- **La API no conecta a la base:** usar `127.0.0.1` en `DATABASE_URL`.
- **El popup de línea no sale:** verificar `line_bp/line_bc` en
  `GET /games/:id/draw` y que el tablero tenga la jugada activa.
- **Reinicio de la API:** el motor retoma desde la base; no vuelve a cantar
  balotas ya registradas.

## 11. Checklist de prueba automática

- [ ] Sala automática con franja de 10 min (solo prueba).
- [ ] Jugadas programadas por la API/UI con venta abierta.
- [ ] Tablero y OBS abiertos; mesa de control cerrada.
- [ ] Popup de línea al completar (≈1 s), 15 s de duración y “Seguimos para
      bingo” al reanudar.
- [ ] Popup de bingo/resultado correcto.
- [ ] OBS con countdown de “Próxima jugada” al terminar.
- [ ] Lista muestra `FINALIZADA` al archivar; `CORTADA`/`CANCELADO` cuando
      corresponda.
- [ ] Restaurar la franja de Millonaria a 15 min al terminar.
