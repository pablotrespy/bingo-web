import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { GamesService } from '../games/games.service';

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
    const expected = process.env.OBS_TOKEN ?? '';
    if (!expected) {
      throw new ServiceUnavailableException(
        'OBS no está configurado: falta OBS_TOKEN en el servidor',
      );
    }
    const provided = Buffer.from(String(token ?? ''));
    const secret = Buffer.from(expected);
    if (
      provided.length !== secret.length ||
      !timingSafeEqual(provided, secret)
    ) {
      throw new UnauthorizedException('Token de OBS inválido');
    }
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
    if (active && this.isLive(active))
      return { ...(await this.compose(active, false)), nextGame, serverNow };
    const lastFinished = await this.games.localLastFinishedDraw(localId);
    if (lastFinished)
      return { ...(await this.compose(lastFinished, true)), nextGame, serverNow };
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
    if (active && this.isLive(active))
      return { ...(await this.compose(active, false)), nextGame, serverNow };
    const lastFinished = await this.games.roomLastFinishedDraw(roomId);
    if (lastFinished)
      return { ...(await this.compose(lastFinished, true)), nextGame, serverNow };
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
    const [winners, winnerCards] = await Promise.all([
      this.games.listWinners(row.id),
      this.games.listWinnerCards(row.id),
    ]);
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
