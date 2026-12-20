import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../db/db.module';
import { GamesService } from '../games/games.service';
import { RoomsService } from '../rooms/rooms.service';
import {
  CardGrid,
  hasBingo,
  hasLine,
  normalizeGrid,
  pickBall,
  SoldCard,
} from './draw-rules';

const ENGINE_LOCK_KEY = 744018730;
const TICK_MS = 1000;
const CELEBRATION_MS = 15_000;
// Ciclo de extracción: cada balota sale cada 4 s en total. Se muestra 3,5 s,
// se canta y se marca, y 500 ms después sale la siguiente.
const BALL_CYCLE_MS = 4_000;
const BALL_MARK_DELAY_MS = 3_500;
// Pausa al cantar línea, medida desde que la balota ganadora queda marcada:
// 15 s de cartón + ~2,5 s de "seguimos para bingo" + 500 ms = 18 s.
const LINE_PAUSE_MS = 18_000;
const RESULT_PAGE_MS = 15_000;
const RESULT_MIN_PAGES = 2;
const POST_RESULT_MS = 30_000;

type RoomConfig = {
  id: string;
  organizationId: string;
  localId: string | null;
  name: string;
  autoStart: boolean;
  drawIntervalMinutes: number;
  saleCloseLeadMinutes: number;
  loadLeadMinutes: number;
  minScheduleLeadMinutes: number;
  maxQueueDelayMinutes: number;
  ballSeconds: number;
};

type OnAir = {
  id: string;
  roomId: string;
  publicCode: string;
  name: string;
  bingoAt: string;
  saleOpenAt: string;
  saleCloseAt: string;
  cardsSold: number;
  loadedAt: string | null;
  archivedAt: string | null;
  driver: string | null;
  phase: string | null;
  started: boolean;
  finished: boolean;
  current: number | null;
  calledNumbers: number[];
  lineBp: number | null;
  lineBc: number | null;
  bingoBp: number | null;
  bingoBc: number | null;
  calledAt: string | null;
  bingoDetectedAt: string | null;
  finishAt: string | null;
  archiveAt: string | null;
  updatedAt: string | null;
  cut: boolean;
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class DrawEngineService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DrawEngineService.name);
  private readonly cardCache = new Map<
    string,
    { cards: SoldCard[]; loadedAt: number }
  >();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly games: GamesService,
    private readonly rooms: RoomsService,
  ) {}

  get enabled() {
    return (
      String(process.env.DRAW_AUTO_ENABLED ?? 'false').toLowerCase() === 'true'
    );
  }

  onModuleInit() {
    if (!this.enabled) {
      this.logger.log(
        'Motor automático apagado (DRAW_AUTO_ENABLED=false). Las jugadas siguen en modo manual.',
      );
      return;
    }
    this.logger.log('Motor automático encendido: revisión cada 1 segundo.');
    this.timer = setInterval(() => {
      void this.tick();
    }, TICK_MS);
    void this.tick();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // El pool es compartido (DbModule); no se cierra aquí.
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    let client: PoolClient | null = null;
    try {
      client = await this.pool.connect();
      const lock = await client.query<{ locked: boolean }>(
        `SELECT pg_try_advisory_lock($1) AS locked`,
        [ENGINE_LOCK_KEY],
      );
      if (!lock.rows[0]?.locked) return;
      try {
        const rooms = await this.rooms.listEngineRooms();
        for (const room of rooms as RoomConfig[]) {
          try {
            await this.reconcileRoom(room, client);
          } catch (error) {
            this.logger.error(
              `Sala ${room.name} (${room.id}): ${messageOf(error)}`,
            );
          }
        }
      } finally {
        await client
          .query(`SELECT pg_advisory_unlock($1)`, [ENGINE_LOCK_KEY])
          .catch(() => undefined);
      }
    } catch (error) {
      this.logger.error(`Revisión del motor: ${messageOf(error)}`);
    } finally {
      client?.release();
      this.running = false;
    }
  }

  private async reconcileRoom(room: RoomConfig, client: PoolClient) {
    // Fuera de la ventana de forzado (+10 min) una jugada con ventas que no
    // llegó a iniciar se cierra sola, con motivo, sin depender de la UI.
    await this.expireUnstarted(room, client);
    const onAir = await this.onAir(room.id, client);
    if (!onAir) {
      // Las salas manuales solo se gestionan mientras tengan una jugada al aire;
      // una vez finalizada no se les carga la siguiente automáticamente.
      if (!room.autoStart) return;
      await this.cancelNoSales(room, client);
      await this.skipOverdue(room, client);
      await this.loadNext(room, client);
      return;
    }
    // El operador manda: una jugada cargada a mano no la toca el motor.
    if (onAir.driver === 'MANUAL') {
      // Al terminar una jugada manual, el canal retoma el automático luego de
      // una gracia para mostrar el resultado.
      if (!onAir.finished) return;
      const touched = onAir.updatedAt ? Date.parse(onAir.updatedAt) : 0;
      if (Date.now() - touched < 5 * 60_000) return;
      await this.archive(onAir, room, client);
      await this.loadNext(room, client);
      return;
    }
    const result = await this.advance(room, onAir, client);
    if (result === 'archived') {
      await this.loadNext(room, client);
      return;
    }
    // Cola: si la siguiente jugada ya superó el tope de retraso, se corta la
    // actual (sin popup) para que la siguiente entre al aire.
    const waiting = await this.queuedTooLate(room, client);
    if (!waiting) return;
    await this.cut(onAir, waiting, room, client);
    await this.loadGame(waiting.id, client);
    const loaded = await this.onAir(room.id, client);
    // La jugada en cola entra al aire aunque haya superado su horario: el
    // corte de la anterior ya respetó el tope de retraso.
    if (loaded) await this.advance(room, loaded, client, true);
  }

  private async advance(
    room: RoomConfig,
    onAir: OnAir,
    client: PoolClient,
    forceStart = false,
  ): Promise<'busy' | 'archived'> {
    const now = Date.now();
    if (!onAir.started) {
      if (
        !forceStart &&
        Number(onAir.cardsSold) === 0 &&
        now >= Date.parse(onAir.saleCloseAt)
      ) {
        await this.skipGame(onAir, 'SIN_VENTAS', room, client);
        return 'archived';
      }
      const bingoMs = Date.parse(onAir.bingoAt);
      if (
        !forceStart &&
        now > bingoMs + Number(room.maxQueueDelayMinutes) * 60_000
      ) {
        await this.skipGame(onAir, 'VENTANA_PERDIDA', room, client);
        return 'archived';
      }
      if (!forceStart && now < bingoMs) return 'busy';
      await this.start(onAir, room, client);
      onAir.started = true;
      onAir.calledNumbers = [];
      onAir.calledAt = null;
    }
    if (onAir.finished) {
      if (!onAir.archiveAt) {
        const counts = await this.winnerCounts(onAir.id, client);
        const pages = Math.max(
          RESULT_MIN_PAGES,
          Math.ceil(Math.max(counts.line, counts.bingo) / 2),
        );
        const archiveAt = new Date(
          now + pages * RESULT_PAGE_MS + POST_RESULT_MS,
        ).toISOString();
        await client.query(
          `UPDATE bingo_draws SET archive_at=$2,updated_at=now() WHERE game_id=$1`,
          [onAir.id, archiveAt],
        );
        onAir.archiveAt = archiveAt;
        return 'busy';
      }
      if (now >= Date.parse(onAir.archiveAt)) {
        await this.archive(onAir, room, client);
        return 'archived';
      }
      return 'busy';
    }
    if (onAir.current !== null) {
      await this.callBall(room, onAir, client);
      return 'busy';
    }
    if (onAir.bingoDetectedAt) {
      if (onAir.finishAt && now >= Date.parse(onAir.finishAt)) {
        await client.query(
          `UPDATE bingo_draws SET finished=true,updated_at=now() WHERE game_id=$1`,
          [onAir.id],
        );
        await client.query(
          `UPDATE bingo_games SET phase='FINALIZADA' WHERE id=$1`,
          [onAir.id],
        );
        await this.event(client, room.id, onAir.id, 'FINISHED');
        onAir.finished = true;
      }
      if (onAir.archiveAt && now >= Date.parse(onAir.archiveAt)) {
        await this.archive(onAir, room, client);
        return 'archived';
      }
      return 'busy';
    }
    await this.callBall(room, onAir, client);
    return 'busy';
  }

  private async start(onAir: OnAir, room: RoomConfig, client: PoolClient) {
    await client.query(
      `UPDATE bingo_games SET started_at=COALESCE(started_at,now()), phase='EN JUEGO' WHERE id=$1`,
      [onAir.id],
    );
    await client.query(
      `UPDATE bingo_draws SET started=true,finished=false,current=NULL,called_numbers='[]'::jsonb,called_at=NULL,bingo_detected_at=NULL,finish_at=NULL,archive_at=NULL,cut=false,cut_reason=NULL,updated_at=now() WHERE game_id=$1`,
      [onAir.id],
    );
    await this.event(client, room.id, onAir.id, 'STARTED', {
      bingoAt: onAir.bingoAt,
    });
  }

  private async callBall(
    room: RoomConfig,
    onAir: OnAir,
    client: PoolClient,
  ) {
    const now = Date.now();
    // Ciclo fijo: la balota sale, se marca a los 3,5 s y la siguiente sale a
    // los 4 s de ciclo (500 ms después de marcar). Para línea se abre una
    // pausa desde el marcado para mostrar el cartón y anunciar "seguimos".
    const gap = BALL_CYCLE_MS;
    const markDelay = BALL_MARK_DELAY_MS;
    if (onAir.current !== null && onAir.calledAt) {
      const elapsed = now - Date.parse(onAir.calledAt);
      if (elapsed < markDelay) return;
      // La balota ya se cantó y entra en calledNumbers: recién aquí se publica
      // el premio, para que el cartón nunca aparezca antes de la balota.
      const ball = Number(onAir.current);
      const markedNumbers = [...onAir.calledNumbers.map(Number), ball];
      const calledSet = new Set(markedNumbers);
      const cards = await this.soldCards(onAir.id);
      const lineCards =
        onAir.lineBp == null
          ? cards.filter((card) => hasLine(card.grid, calledSet))
          : [];
      const firstBingo =
        onAir.bingoDetectedAt == null &&
        cards.some((card) => hasBingo(card.grid, calledSet));
      const bingoCards = firstBingo
        ? cards.filter((card) => hasBingo(card.grid, calledSet))
        : [];
      const lineBp = lineCards.length ? ball : onAir.lineBp;
      const lineBc = lineCards.length ? markedNumbers.length : onAir.lineBc;
      const bingoBp = firstBingo ? ball : onAir.bingoBp;
      const bingoBc = firstBingo ? markedNumbers.length : onAir.bingoBc;
      const detectedAt = firstBingo
        ? new Date(now).toISOString()
        : onAir.bingoDetectedAt;
      const finishAt = firstBingo
        ? new Date(now + CELEBRATION_MS).toISOString()
        : onAir.finishAt;
      // Si hay línea, la pausa se mide desde el marcado (15 s cartón +
      // "seguimos" + 500 ms = 18 s). En caso normal se conserva la hora de
      // extracción para que la siguiente balota salga a los 4 s de ciclo.
      const linePause = lineCards.length > 0 && !firstBingo;
      const calledAt = linePause
        ? new Date(now + (LINE_PAUSE_MS - gap)).toISOString()
        : (onAir.calledAt ?? new Date(now - markDelay).toISOString());
      await client.query(
        `UPDATE bingo_draws SET called_numbers=$2::jsonb,current=NULL,called_at=$3,line_bp=$4,line_bc=$5,bingo_bp=$6,bingo_bc=$7,bingo_detected_at=$8,finish_at=$9,updated_at=now() WHERE game_id=$1`,
        [
          onAir.id,
          JSON.stringify(markedNumbers),
          calledAt,
          lineBp,
          lineBc,
          bingoBp,
          bingoBc,
          detectedAt,
          finishAt,
        ],
      );
      onAir.calledNumbers = markedNumbers;
      onAir.current = null;
      onAir.calledAt = calledAt;
      onAir.lineBp = lineBp;
      onAir.lineBc = lineBc;
      onAir.bingoBp = bingoBp;
      onAir.bingoBc = bingoBc;
      onAir.bingoDetectedAt = detectedAt;
      onAir.finishAt = finishAt;
      if (lineCards.length) {
        await this.games.registerWinners(onAir.id, {
          prizeType: 'line',
          cards: lineCards.map((card) => card.cardNumber),
          bp: ball,
          bc: markedNumbers.length,
          calledNumbers: markedNumbers,
        });
        await this.event(client, room.id, onAir.id, 'LINE', {
          ball,
          called: markedNumbers.length,
          cards: lineCards.map((card) => card.cardNumber),
        });
      }
      if (firstBingo) {
        await this.games.registerWinners(onAir.id, {
          prizeType: 'bingo',
          cards: bingoCards.map((card) => card.cardNumber),
          bp: ball,
          bc: markedNumbers.length,
          calledNumbers: markedNumbers,
        });
        const counts = await this.winnerCounts(onAir.id, client);
        const pages = Math.max(
          RESULT_MIN_PAGES,
          Math.ceil(Math.max(counts.line, counts.bingo) / 2),
        );
        const archiveAt = new Date(
          now + CELEBRATION_MS + pages * RESULT_PAGE_MS + POST_RESULT_MS,
        ).toISOString();
        await client.query(
          `UPDATE bingo_draws SET archive_at=$2,updated_at=now() WHERE game_id=$1`,
          [onAir.id, archiveAt],
        );
        await client.query(
          `UPDATE bingo_games SET phase='BINGO' WHERE id=$1`,
          [onAir.id],
        );
        onAir.archiveAt = archiveAt;
        await this.event(client, room.id, onAir.id, 'BINGO', {
          ball,
          called: markedNumbers.length,
          cards: bingoCards.map((card) => card.cardNumber),
          pages,
        });
      }
      return;
    }
    if (onAir.calledAt && now - Date.parse(onAir.calledAt) < gap) return;
    const called = Array.isArray(onAir.calledNumbers)
      ? onAir.calledNumbers.map((value) => Number(value))
      : [];
    if (called.length >= 90) {
      const finishAt = new Date(now).toISOString();
      const archiveAt = new Date(
        now + RESULT_MIN_PAGES * RESULT_PAGE_MS + POST_RESULT_MS,
      ).toISOString();
      await client.query(
        `UPDATE bingo_draws SET finished=true,bingo_detected_at=COALESCE(bingo_detected_at,now()),finish_at=COALESCE(finish_at,$2),archive_at=COALESCE(archive_at,$3),updated_at=now() WHERE game_id=$1`,
        [onAir.id, finishAt, archiveAt],
      );
      await client.query(
        `UPDATE bingo_games SET phase='FINALIZADA' WHERE id=$1`,
        [onAir.id],
      );
      await this.event(client, room.id, onAir.id, 'FINISHED', {
        reason: 'Sin balotas disponibles',
      });
      onAir.finished = true;
      return;
    }
    const ball = pickBall(called);
    if (ball == null) return;
    const calledAt = new Date(now).toISOString();
    await client.query(
      `UPDATE bingo_draws SET called_numbers=$2::jsonb,current=$3,called_at=$4,updated_at=now() WHERE game_id=$1`,
      [onAir.id, JSON.stringify(called), ball, calledAt],
    );
    onAir.calledNumbers = called;
    onAir.current = ball;
    onAir.calledAt = calledAt;
  }

  private async archive(
    onAir: OnAir,
    room: RoomConfig,
    client: PoolClient,
  ) {
    await client.query(
      `UPDATE bingo_games SET archived_at=now(), phase=$2 WHERE id=$1`,
      [onAir.id, onAir.cut ? 'CORTADA' : 'FINALIZADA'],
    );
    await client.query(
      `UPDATE bingo_draws SET archive_at=COALESCE(archive_at,now()), updated_at=now() WHERE game_id=$1`,
      [onAir.id],
    );
    await this.event(client, room.id, onAir.id, 'ARCHIVED');
    this.cardCache.delete(onAir.id);
  }

  private async skipGame(
    onAir: OnAir,
    reason: string,
    room: RoomConfig,
    client: PoolClient,
  ) {
    await client.query(
      `UPDATE bingo_draws SET finished=true,cut=($2 <> 'SIN_VENTAS'),cut_reason=$2,updated_at=now() WHERE game_id=$1`,
      [onAir.id, reason],
    );
    await client.query(
      `UPDATE bingo_games SET archived_at=now(),canceled=true,phase=$2 WHERE id=$1`,
      [onAir.id, reason],
    );
    await this.event(client, room.id, onAir.id, 'SKIPPED', { reason });
    this.cardCache.delete(onAir.id);
  }

  private async cut(
    onAir: OnAir,
    next: { id: string; bingoAt: string },
    room: RoomConfig,
    client: PoolClient,
  ) {
    await client.query(
      `UPDATE bingo_draws SET finished=true,cut=true,cut_reason='TIEMPO',updated_at=now() WHERE game_id=$1`,
      [onAir.id],
    );
    await client.query(
      `UPDATE bingo_games SET archived_at=now(),phase='CORTADA' WHERE id=$1`,
      [onAir.id],
    );
    await this.event(client, room.id, onAir.id, 'CUT', {
      reason: 'TIEMPO',
      nextGameId: next.id,
      nextBingoAt: next.bingoAt,
    });
    this.cardCache.delete(onAir.id);
  }

  private async expireUnstarted(room: RoomConfig, client: PoolClient) {
    const result = await client.query<{ id: string }>(
      `UPDATE bingo_games g SET canceled=true,phase='EXPIRADA',cancel_reason='NO_INICIO',archived_at=COALESCE(g.archived_at,now()),loaded_at=NULL WHERE g.room_id=$1 AND g.canceled=false AND g.archived_at IS NULL AND g.started_at IS NULL AND g.cards_sold > 0 AND COALESCE((SELECT d.started FROM bingo_draws d WHERE d.game_id=g.id),false)=false AND COALESCE(jsonb_array_length((SELECT d.called_numbers FROM bingo_draws d WHERE d.game_id=g.id)),0)=0 AND g.bingo_at + interval '10 minutes' < now() RETURNING g.id`,
      [room.id],
    );
    for (const row of result.rows) {
      await client.query(
        `UPDATE bingo_draws SET finished=true,cut=true,cut_reason='NO_INICIO',archive_at=COALESCE(archive_at,now()),updated_at=now() WHERE game_id=$1`,
        [row.id],
      );
      await this.event(client, room.id, row.id, 'EXPIRED', {
        reason: 'NO_INICIO',
      });
    }
  }

  private async cancelNoSales(room: RoomConfig, client: PoolClient) {
    const result = await client.query<{ id: string }>(
      `UPDATE bingo_games SET canceled=true,phase='CANCELADA' WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND loaded_at IS NULL AND cards_sold=0 AND bingo_at - ($2 * interval '1 minute') <= now() RETURNING id`,
      [room.id, room.loadLeadMinutes],
    );
    for (const row of result.rows) {
      await this.event(client, room.id, row.id, 'CANCELED', {
        reason: 'SIN_VENTAS',
      });
    }
  }

  private async skipOverdue(room: RoomConfig, client: PoolClient) {
    const result = await client.query<{ id: string }>(
      `UPDATE bingo_games SET canceled=true,phase='SALTADA' WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND loaded_at IS NULL AND bingo_at + ($2 * interval '1 minute') < now() RETURNING id`,
      [room.id, room.maxQueueDelayMinutes],
    );
    for (const row of result.rows) {
      await this.event(client, room.id, row.id, 'SKIPPED', {
        reason: 'VENTANA_PERDIDA',
      });
    }
  }

  private async loadNext(room: RoomConfig, client: PoolClient) {
    if (!room.autoStart) return;
    const next = await client.query<{ id: string }>(
      `SELECT id FROM bingo_games WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND loaded_at IS NULL AND driver IS DISTINCT FROM 'MANUAL' AND cards_sold > 0 AND bingo_at - ($2 * interval '1 minute') <= now() AND bingo_at + ($3 * interval '1 minute') >= now() ORDER BY bingo_at ASC LIMIT 1`,
      [room.id, room.loadLeadMinutes, room.maxQueueDelayMinutes],
    );
    if (!next.rowCount) return;
    await this.loadGame(next.rows[0].id, client);
    const loaded = await this.onAir(room.id, client);
    if (loaded) await this.advance(room, loaded, client);
  }

  private async queuedTooLate(room: RoomConfig, client: PoolClient) {
    if (!room.autoStart) return null;
    const result = await client.query<{ id: string; bingoAt: string }>(
      `SELECT id,bingo_at AS "bingoAt" FROM bingo_games WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND loaded_at IS NULL AND driver IS DISTINCT FROM 'MANUAL' AND cards_sold > 0 AND bingo_at + ($2 * interval '1 minute') <= now() ORDER BY bingo_at ASC LIMIT 1`,
      [room.id, room.maxQueueDelayMinutes],
    );
    return result.rows[0] ?? null;
  }

  private async loadGame(gameId: string, client: PoolClient) {
    await client.query(
      `UPDATE bingo_games SET loaded_at=now(),driver='AUTO',archived_at=NULL,canceled=false,phase='ESPERA' WHERE id=$1`,
      [gameId],
    );
    await client.query(
      `INSERT INTO bingo_draws (game_id,started,finished,current,called_numbers,updated_at) VALUES ($1,false,false,NULL,'[]'::jsonb,now()) ON CONFLICT (game_id) DO UPDATE SET started=false,finished=false,current=NULL,called_numbers='[]'::jsonb,line_bp=NULL,line_bc=NULL,bingo_bp=NULL,bingo_bc=NULL,called_at=NULL,bingo_detected_at=NULL,finish_at=NULL,archive_at=NULL,cut=false,cut_reason=NULL,updated_at=now()`,
      [gameId],
    );
    await this.event(client, null, gameId, 'LOADED');
  }

  private async onAir(roomId: string, client: PoolClient) {
    const result = await client.query<OnAir>(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,COALESCE(d.started,false) AS started,COALESCE(d.finished,false) AS finished,d.current,COALESCE(d.called_numbers,'[]'::jsonb) AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.called_at AS "calledAt",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt",COALESCE(d.cut,false) AS cut FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE g.room_id=$1 AND g.loaded_at IS NOT NULL AND g.archived_at IS NULL AND g.canceled=false ORDER BY g.loaded_at DESC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }

  private async winnerCounts(gameId: string, client: PoolClient) {
    const result = await client.query<{ line: number; bingo: number }>(
      `SELECT COUNT(*) FILTER (WHERE prize_type='line')::int AS line,COUNT(*) FILTER (WHERE prize_type='bingo')::int AS bingo FROM bingo_winners WHERE game_id=$1`,
      [gameId],
    );
    return {
      line: Number(result.rows[0]?.line ?? 0),
      bingo: Number(result.rows[0]?.bingo ?? 0),
    };
  }

  private async soldCards(gameId: string) {
    const cached = this.cardCache.get(gameId);
    if (cached && Date.now() - cached.loadedAt < 5 * 60 * 1000)
      return cached.cards;
    const rows = await this.games.listCards(gameId);
    const cards: SoldCard[] = [];
    for (const row of rows as { cardNumber: number | string; grid: unknown }[]) {
      const grid: CardGrid | null = normalizeGrid(row.grid);
      if (grid) cards.push({ cardNumber: Number(row.cardNumber), grid });
    }
    this.cardCache.set(gameId, { cards, loadedAt: Date.now() });
    return cards;
  }

  private async event(
    client: PoolClient,
    roomId: string | null,
    gameId: string | null,
    event: string,
    details: Record<string, unknown> = {},
  ) {
    try {
      await client.query(
        `INSERT INTO draw_engine_events (id,game_id,room_id,event,details) VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), gameId, roomId, event, JSON.stringify(details)],
      );
    } catch (error) {
      this.logger.warn(`No se pudo registrar el evento ${event}: ${messageOf(error)}`);
    }
  }

  async overview() {
    const rooms = (await this.rooms.listEngineRooms()) as RoomConfig[];
    const client = await this.pool.connect();
    try {
      const result = [];
      for (const room of rooms) {
        const onAir = await this.onAir(room.id, client);
        const next = await client.query<{
          id: string;
          publicCode: string;
          name: string;
          bingoAt: string;
        }>(
          `SELECT id,public_code AS "publicCode",name,bingo_at AS "bingoAt" FROM bingo_games WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND loaded_at IS NULL ORDER BY bingo_at ASC LIMIT 1`,
          [room.id],
        );
        result.push({
          room: {
            id: room.id,
            name: room.name,
            localId: room.localId,
            autoStart: room.autoStart,
            drawIntervalMinutes: room.drawIntervalMinutes,
            loadLeadMinutes: room.loadLeadMinutes,
            saleCloseLeadMinutes: room.saleCloseLeadMinutes,
            maxQueueDelayMinutes: room.maxQueueDelayMinutes,
            ballSeconds: room.ballSeconds,
          },
          onAir: onAir
            ? {
                id: onAir.id,
                name: onAir.name,
                publicCode: onAir.publicCode,
                bingoAt: onAir.bingoAt,
                driver: onAir.driver,
                phase: onAir.phase,
                started: onAir.started,
                finished: onAir.finished,
                called: onAir.calledNumbers?.length ?? 0,
                bingoDetectedAt: onAir.bingoDetectedAt,
                finishAt: onAir.finishAt,
                archiveAt: onAir.archiveAt,
              }
            : null,
          next: next.rows[0] ?? null,
        });
      }
      return {
        enabled: this.enabled,
        tickMs: TICK_MS,
        serverNow: new Date().toISOString(),
        rooms: result,
      };
    } finally {
      client.release();
    }
  }
}
