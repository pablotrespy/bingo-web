import { Injectable } from '@nestjs/common';
import { GamesService } from '../games/games.service';
import { assertObsToken } from './obs-token';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DrawRow = {
  id: string;
  publicCode?: string;
  name?: string;
  bingoAt?: string;
  roomName?: string;
  linePrize?: string;
  bingoPrize?: string;
  cardValue?: string;
  totalPrize?: string;
  started?: boolean;
  finished?: boolean;
  current?: number | null;
  calledNumbers?: number[];
  lineBp?: number | null;
  lineBc?: number | null;
  bingoBp?: number | null;
  bingoBc?: number | null;
  updatedAt?: string | null;
};

@Injectable()
export class ObsService {
  constructor(private readonly games: GamesService) {}

  private assertToken(token: string) {
    assertObsToken(token);
  }

  async localState(localId: string, token: string) {
    this.assertToken(token);
    const serverNow = new Date().toISOString();
    if (!localId || !UUID_PATTERN.test(localId)) {
      return {
        finished: false,
        game: null,
        draw: null,
        winners: [],
        winnerCards: [],
        nextGame: null,
        serverNow,
        notice: 'La vista OBS requiere una sala real.',
      };
    }
    const nextGame = await this.games.nextLocalGame(localId);
    const active = await this.games.activeLocalDraw(localId);
    if (active && !active.finished && this.isLive(active))
      return { ...(await this.compose(active, false)), nextGame, serverNow };
    // Mostrar el resultado de la última jugada finalizada aunque ya exista la
    // siguiente en cola (si no, OBS se queda en "Próxima jugada" y pierde el popup).
    const lastFinished = await this.games.localLastFinishedDraw(localId);
    if (lastFinished)
      return { ...(await this.compose(lastFinished, true)), nextGame, serverNow };
    if (nextGame)
      return this.emptyState(nextGame, serverNow);
    return {
      finished: false,
      game: null,
      draw: null,
      winners: [],
      winnerCards: [],
      nextGame,
      serverNow,
    };
  }

  async roomState(roomId: string, token: string) {
    this.assertToken(token);
    const serverNow = new Date().toISOString();
    if (!roomId || !UUID_PATTERN.test(roomId)) {
      return {
        finished: false,
        game: null,
        draw: null,
        winners: [],
        winnerCards: [],
        nextGame: null,
        serverNow,
        notice: 'La vista OBS requiere una sala válida.',
      };
    }
    const nextGame = await this.games.nextRoomGame(roomId);
    const active = await this.games.activeRoomDraw(roomId);
    if (active && !active.finished && this.isLive(active))
      return { ...(await this.compose(active, false)), nextGame, serverNow };
    // Mostrar el resultado de la última jugada finalizada aunque ya exista la
    // siguiente en cola (si no, OBS se queda en "Próxima jugada" y pierde el popup).
    const lastFinished = await this.games.roomLastFinishedDraw(roomId);
    if (lastFinished)
      return { ...(await this.compose(lastFinished, true)), nextGame, serverNow };
    if (nextGame)
      return this.emptyState(nextGame, serverNow);
    return {
      finished: false,
      game: null,
      draw: null,
      winners: [],
      winnerCards: [],
      nextGame,
      serverNow,
    };
  }

  async replayState(gameId: string, token: string) {
    this.assertToken(token);
    const serverNow = new Date().toISOString();
    if (!gameId || !UUID_PATTERN.test(gameId)) {
      return { finished: false, game: null, draw: null, winners: [], winnerCards: [], nextGame: null, serverNow, notice: 'La repetición requiere una jugada válida.' };
    }
    const row = await this.games.replayDraw(gameId);
    if (!row) {
      return { finished: false, game: null, draw: null, winners: [], winnerCards: [], nextGame: null, serverNow, notice: 'Jugada no encontrada.' };
    }
    if (Number(row.cardsSold ?? 0) <= 0) {
      return { finished: false, game: null, draw: null, winners: [], winnerCards: [], nextGame: null, serverNow, notice: 'Solo se puede repetir una jugada con ventas.' };
    }
    return { ...(await this.compose(row as DrawRow, Boolean(row.finished))), nextGame: null, serverNow, replay: true };
  }

  private emptyState(nextGame: unknown, serverNow: string) {
    return {
      finished: false,
      game: null,
      draw: null,
      winners: [],
      winnerCards: [],
      nextGame,
      serverNow,
    };
  }

  /**
   * Evita que OBS muestre jugadas abandonadas (por ejemplo, un sorteo que
   * quedó "en juego" de otro día). Una jugada se considera vigente si el
   * sorteo se actualizó en las últimas 6 horas o si su horario está cerca.
   */
  private isLive(row: DrawRow) {
    const within = (
      value: string | null | undefined,
      beforeMs: number,
      afterMs: number,
    ) => {
      if (!value) return false;
      const time = Date.parse(value);
      if (!Number.isFinite(time)) return false;
      const delta = Date.now() - time;
      return delta <= beforeMs && delta >= -afterMs;
    };
    const sixHours = 6 * 60 * 60 * 1000;
    const scheduledWindow = 12 * 60 * 60 * 1000;
    const twoHours = 2 * 60 * 60 * 1000;
    const notStarted = !row.started && (row.calledNumbers?.length ?? 0) === 0;
    if (notStarted) {
      // Una jugada seleccionada (sin iniciar) debe verse en OBS: se muestra si
      // la selección es reciente o si el bingo está programado para cerca.
      return (
        within(row.updatedAt, twoHours, 0) ||
        within(row.bingoAt, sixHours, scheduledWindow)
      );
    }
    // Una jugada ya iniciada (o con balotas) solo se considera vigente por su
    // actividad reciente; así una jugada abandonada de otro día no tapa el
    // tablero (ni el "fin" de la jugada actual).
    return within(row.updatedAt, sixHours, 0);
  }

  private async compose(row: DrawRow, finishedFallback: boolean) {
    const winners = await this.games.listWinners(row.id);
    const needsCards = winners.some((winner) => {
      const type = String((winner as { prizeType?: string })?.prizeType ?? '').toLowerCase();
      return type === 'line' || type === 'linea' || type === 'bingo';
    });
    const winnerCards = needsCards ? await this.games.listWinnerCards(row.id) : [];
    const finished = Boolean(row.finished ?? finishedFallback);
    return {
      finished,
      game: {
        id: row.id,
        publicCode: row.publicCode ?? null,
        name: row.name ?? null,
        bingoAt: row.bingoAt ?? null,
        roomName: row.roomName ?? null,
        linePrize: row.linePrize ?? null,
        bingoPrize: row.bingoPrize ?? null,
        cardValue: row.cardValue ?? null,
        totalPrize: row.totalPrize ?? null,
      },
      draw: {
        started: Boolean(row.started),
        finished,
        current: row.current ?? null,
        calledNumbers: Array.isArray(row.calledNumbers)
          ? row.calledNumbers
          : [],
        lineBp: row.lineBp ?? null,
        lineBc: row.lineBc ?? null,
        bingoBp: row.bingoBp ?? null,
        bingoBc: row.bingoBc ?? null,
        updatedAt: row.updatedAt ?? null,
      },
      winners,
      winnerCards,
    };
  }
}

