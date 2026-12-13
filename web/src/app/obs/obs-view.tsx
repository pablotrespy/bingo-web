"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BingoBoardStage,
  ResultPopup,
  WinnerCardsPopup,
  formatDate,
  formatTime,
  type BingoWinnerCard,
} from "@/components/bingo/bingo-ui";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

const OBS_AUDIO_BASE = "/audio/obs";
const numberClip = (number: number) => `${OBS_AUDIO_BASE}/n${String(number).padStart(2, "0")}.wav`;
const LINE_CLIP = `${OBS_AUDIO_BASE}/linea.wav`;
const BINGO_CLIP = `${OBS_AUDIO_BASE}/bingo.wav`;
const FINISHED_CLIP = `${OBS_AUDIO_BASE}/finalizado.wav`;
const SEGUIMOS_CLIP = `${OBS_AUDIO_BASE}/seguimos.wav`;

type Winner = {
  prizeType?: "line" | "bingo" | string;
  cardNumber: number;
  prizeShare?: string | number;
  prizeTotal?: string | number;
  calledNumbers?: number[];
};

type WinnerCard = {
  prizeType?: string;
  cardNumber: number;
  grid?: (number | null)[][] | string | null;
};

type ObsGame = {
  id: string;
  publicCode?: string | null;
  name?: string | null;
  bingoAt?: string | null;
  roomName?: string | null;
  linePrize?: string | number | null;
  bingoPrize?: string | number | null;
};

type ObsNextGame = {
  id: string;
  publicCode?: string | null;
  name?: string | null;
  bingoAt?: string | null;
  cardsSold?: number | null;
};

type ObsDraw = {
  started: boolean;
  finished: boolean;
  current: number | null;
  calledNumbers: number[];
  lineBp?: number | null;
  lineBc?: number | null;
  bingoBp?: number | null;
  bingoBc?: number | null;
};

type ObsState = {
  finished: boolean;
  game: ObsGame | null;
  draw: ObsDraw | null;
  winners: Winner[];
  winnerCards: WinnerCard[];
  nextGame?: ObsNextGame | null;
  serverNow?: string | null;
  notice?: string;
};

type Overlay = { kind: "line" | "winner" | "result"; gameId: string } | null;
type Stage = {
  gameId: string;
  stage: "idle" | "line" | "lineShown" | "winner" | "result" | "done";
};

// Reproduce los audios de la vista OBS de a uno, para que los anuncios no se
// pisen entre sí (balota nueva justo cuando suena línea/bingo/fin).
class ObsAudioQueue {
  private queue: string[] = [];
  private cache = new Map<string, HTMLAudioElement>();
  private playing = false;
  private blocked = false;

  play(urls: string[]) {
    const valid = urls.filter(Boolean);
    if (!valid.length) return;
    this.queue.push(...valid);
    this.next();
  }

  // Los navegadores comunes bloquean el autoplay hasta un clic; OBS no.
  resume() {
    if (!this.blocked) return;
    this.blocked = false;
    this.next();
  }

  private element(url: string) {
    let element = this.cache.get(url);
    if (!element) {
      element = new Audio(url);
      element.preload = "auto";
      element.volume = 1;
      this.cache.set(url, element);
    }
    return element;
  }

  private next() {
    if (this.playing || this.blocked) return;
    const url = this.queue.shift();
    if (!url) return;
    const element = this.element(url);
    this.playing = true;
    let settled = false;
    let watchdog: number | null = null;
    const release = () => {
      if (settled) return;
      settled = true;
      if (watchdog !== null) window.clearTimeout(watchdog);
      element.onended = null;
      element.onerror = null;
      this.playing = false;
      this.next();
    };
    element.onended = release;
    element.onerror = release;
    watchdog = window.setTimeout(release, 10000);
    try {
      element.currentTime = 0;
    } catch {
      // El elemento puede no admitir seek antes de cargar; no es bloqueante.
    }
    const result = element.play();
    if (result && typeof result.catch === "function") {
      result.catch((error: unknown) => {
        if (settled) return;
        settled = true;
        if (watchdog !== null) window.clearTimeout(watchdog);
        element.onended = null;
        element.onerror = null;
        this.playing = false;
        if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "NotAllowedError") {
          // Autoplay bloqueado: se reintenta con el primer clic/tecla.
          this.blocked = true;
          this.queue.unshift(url);
        } else {
          this.next();
        }
      });
    }
  }
}

// Cuenta regresiva para el tablero libre: HH:MM:SS si falta más de una hora,
// MM:SS en caso contrario. Sin jugada próxima muestra el guion de espera.
function formatCountdown(remainingMs: number | null) {
  if (remainingMs == null || !Number.isFinite(remainingMs)) return "--:--";
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function normalizeGrid(grid: WinnerCard["grid"]): (number | null)[][] | null {
  if (Array.isArray(grid)) return grid as (number | null)[][];
  if (typeof grid === "string") {
    try {
      const parsed = JSON.parse(grid);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export default function ObsView({ localId, roomId, token }: { localId: string; roomId: string; token: string }) {
  const [state, setState] = useState<ObsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [overlayPage, setOverlayPage] = useState(0);
  const [prizeIndex, setPrizeIndex] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const [clockSkewMs, setClockSkewMs] = useState(0);

  const stageRef = useRef<Stage | null>(null);
  const lastDrawRef = useRef<{
    gameId: string;
    finished: boolean;
    called: number;
  } | null>(null);
  const latestStateRef = useRef<ObsState | null>(null);
  latestStateRef.current = state;

  const audioRef = useRef<ObsAudioQueue | null>(null);
  const getAudio = () => {
    if (!audioRef.current) audioRef.current = new ObsAudioQueue();
    return audioRef.current;
  };
  const audioTrackerRef = useRef<{
    gameId: string | null;
    count: number;
    line: boolean;
    bingo: boolean;
    finished: boolean;
  }>({ gameId: null, count: 0, line: false, bingo: false, finished: false });

  useEffect(() => {
    const audio = getAudio();
    const unlock = () => audio.resume();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    // getAudio usa una ref estable; solo se registra una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if ((!localId && !roomId) || !token) {
      setError(
        "Faltan parámetros en la URL. Usa /obs?room=ID_DE_SALA&token=TOKEN (o local=ID_DE_LOCAL para salas físicas).",
      );
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const endpoint = roomId
          ? `${API_URL}/obs/room/${encodeURIComponent(roomId)}?token=${encodeURIComponent(token)}`
          : `${API_URL}/obs/local/${encodeURIComponent(localId)}?token=${encodeURIComponent(token)}`;
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) {
          if (!cancelled) {
            setError(
              response.status === 401 || response.status === 503
                ? "Token de OBS inválido o no configurado en la API."
                : "No se pudo cargar el estado de la sala.",
            );
          }
          return;
        }
        const data = (await response.json()) as ObsState;
        if (cancelled) return;
        setState(data);
        setError(data.notice ?? null);
      } catch {
        if (!cancelled) setError("Sin conexión con la API del bingo.");
      }
    };
    load();
    const timer = window.setInterval(load, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [localId, roomId, token]);

  // Reloj del tablero: usa la hora del servidor para que la cuenta regresiva
  // de "Próxima jugada" no dependa del reloj de la PC de OBS.
  useEffect(() => {
    if (!state?.serverNow) return;
    const server = Date.parse(state.serverNow);
    if (Number.isFinite(server)) setClockSkewMs(server - Date.now());
  }, [state?.serverNow]);

  useEffect(() => {
    const update = () => setNowMs(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const game = state?.game ?? null;
  const draw = state?.draw ?? null;
  const finished = Boolean(state?.finished);
  const boardGame = finished ? null : game;
  const called = finished ? [] : (draw?.calledNumbers ?? []);
  const current = finished ? null : (draw?.current ?? null);
  const lineDone = !finished && draw?.lineBp != null && draw?.lineBc != null;
  const drawStarted = !finished && (Boolean(draw?.started) || called.length > 0);
  const winners = state?.winners ?? [];
  const bingoWinners = winners.filter((item) => item.prizeType === "bingo");
  const lineWinners = winners.filter((item) => item.prizeType === "line");
  const bingoSolved = bingoWinners.length > 0;
  const lineSolved = lineWinners.length > 0;

  const nextGame = state?.nextGame ?? null;
  const serverNowMs = nowMs > 0 && clockSkewMs !== 0 ? nowMs + clockSkewMs : nowMs;
  const nextGameRemaining = nextGame?.bingoAt && serverNowMs > 0 ? Date.parse(nextGame.bingoAt) - serverNowMs : null;
  const nextGameCountdown = formatCountdown(nextGameRemaining);

  const winnerGridMap = useMemo(() => {
    const map = new Map<number, (number | null)[][]>();
    for (const card of state?.winnerCards ?? []) {
      const grid = normalizeGrid(card.grid);
      if (grid) map.set(Number(card.cardNumber), grid);
    }
    return map;
  }, [state?.winnerCards]);

  const buildPreviewCards = (list: Winner[]): BingoWinnerCard[] =>
    list
      .map((winner) => {
        const grid = winnerGridMap.get(Number(winner.cardNumber));
        return grid
          ? {
              cardNumber: Number(winner.cardNumber),
              grid,
              called: Array.isArray(winner.calledNumbers) ? winner.calledNumbers : [],
            }
          : null;
      })
      .filter((card): card is BingoWinnerCard => Boolean(card));

  const previewCards = buildPreviewCards(bingoWinners);
  const linePreviewCards = buildPreviewCards(lineWinners);

  const buildResultCards = (type: "line" | "bingo") =>
    winners
      .filter((item) => item.prizeType === type)
      .map((item) => ({
        cardNumber: Number(item.cardNumber),
        prize: Number(item.prizeShare ?? item.prizeTotal ?? 0),
        grid: winnerGridMap.get(Number(item.cardNumber)) ?? null,
        called: Array.isArray(item.calledNumbers) ? item.calledNumbers : [],
      }));

  const resultLine = buildResultCards("line");
  const resultBingo = buildResultCards("bingo");

  const sectionGameId = game?.id ?? null;

  useEffect(() => {
    if (!sectionGameId) {
      stageRef.current = null;
      lastDrawRef.current = null;
      setOverlay(null);
      return;
    }
    const previous = lastDrawRef.current;
    const restarted =
      !previous ||
      previous.gameId !== sectionGameId ||
      (previous.finished && !finished) ||
      (previous.called > 0 && called.length === 0 && !finished);
    lastDrawRef.current = {
      gameId: sectionGameId,
      finished,
      called: called.length,
    };
    if (restarted) {
      stageRef.current = { gameId: sectionGameId, stage: "idle" };
      setOverlay(null);
      setOverlayPage(0);
    }
    const stage = stageRef.current;
    if (!stage) return;
    if (finished) {
      if (stage.stage === "idle" || stage.stage === "lineShown") {
        if (winners.length > 0) {
          stage.stage = "result";
          setOverlay({ kind: "result", gameId: sectionGameId });
        } else {
          stage.stage = "done";
        }
      }
      return;
    }
    if (bingoSolved && (stage.stage === "idle" || stage.stage === "lineShown")) {
      stage.stage = "winner";
      setOverlay({ kind: "winner", gameId: sectionGameId });
      return;
    }
    if (lineSolved && !bingoSolved && stage.stage === "idle" && linePreviewCards.length > 0) {
      stage.stage = "line";
      setOverlay({ kind: "line", gameId: sectionGameId });
    }
  }, [sectionGameId, finished, called.length, bingoSolved, lineSolved, linePreviewCards.length, winners.length]);

  useEffect(() => {
    const audio = getAudio();
    const tracker = audioTrackerRef.current;
    if (!sectionGameId) {
      tracker.gameId = null;
      tracker.count = 0;
      tracker.line = false;
      tracker.bingo = false;
      tracker.finished = false;
      return;
    }
    if (tracker.gameId !== sectionGameId) {
      // Jugada nueva (o primera carga de OBS): no repetir lo que ya estaba.
      tracker.gameId = sectionGameId;
      tracker.count = called.length;
      tracker.line = lineDone;
      tracker.bingo = bingoSolved;
      tracker.finished = finished;
      return;
    }
    if (finished) {
      if (!tracker.finished) {
        tracker.finished = true;
        if (tracker.count > 0 || bingoSolved || winners.length > 0) {
          audio.play([FINISHED_CLIP]);
        }
        tracker.count = 0;
        tracker.line = false;
        tracker.bingo = false;
      }
      return;
    }
    if (tracker.finished) {
      // Se reanudó o se volvió a cargar la misma jugada: tomar como base.
      tracker.finished = false;
      tracker.count = called.length;
      tracker.line = lineDone;
      tracker.bingo = bingoSolved;
      return;
    }
    if (called.length < tracker.count) {
      // Se reinició el bolillero: no anunciar lo que ya no está.
      tracker.count = called.length;
      tracker.line = lineDone;
      tracker.bingo = bingoSolved;
      return;
    }
    if (called.length > tracker.count) {
      const fresh = called.slice(tracker.count);
      tracker.count = called.length;
      audio.play(fresh.map(numberClip));
    }
    if (lineDone && !tracker.line) {
      tracker.line = true;
      audio.play(bingoSolved ? [LINE_CLIP] : [LINE_CLIP, SEGUIMOS_CLIP]);
    }
    if (bingoSolved && !tracker.bingo) {
      tracker.bingo = true;
      audio.play([BINGO_CLIP]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionGameId, finished, called.length, lineDone, bingoSolved, winners.length]);

  useEffect(() => {
    if (overlay?.kind !== "winner") return;
    const snapshot = latestStateRef.current;
    const bingo = (snapshot?.winners ?? []).filter((item) => item.prizeType === "bingo");
    const gridMap = new Map<number, (number | null)[][]>();
    for (const card of snapshot?.winnerCards ?? []) {
      const grid = normalizeGrid(card.grid);
      if (grid) gridMap.set(Number(card.cardNumber), grid);
    }
    const count = bingo.filter((winner) => gridMap.has(Number(winner.cardNumber))).length;
    const pages = Math.max(1, Math.ceil(count / 2));
    setOverlayPage(0);
    const rotate = pages > 1 ? window.setInterval(() => setOverlayPage((page) => (page + 1) % pages), 5000) : null;
    const timer = window.setTimeout(() => {
      const stage = stageRef.current;
      if (stage && stage.gameId === overlay.gameId) stage.stage = "result";
      setOverlayPage(0);
      setOverlay({ kind: "result", gameId: overlay.gameId });
    }, 15000);
    return () => {
      if (rotate) window.clearInterval(rotate);
      window.clearTimeout(timer);
    };
  }, [overlay]);

  useEffect(() => {
    if (overlay?.kind !== "line") return;
    const snapshot = latestStateRef.current;
    const line = (snapshot?.winners ?? []).filter((item) => item.prizeType === "line");
    const gridMap = new Map<number, (number | null)[][]>();
    for (const card of snapshot?.winnerCards ?? []) {
      const grid = normalizeGrid(card.grid);
      if (grid) gridMap.set(Number(card.cardNumber), grid);
    }
    const count = line.filter((winner) => gridMap.has(Number(winner.cardNumber))).length;
    const pages = Math.max(1, Math.ceil(count / 2));
    setOverlayPage(0);
    const rotate = pages > 1 ? window.setInterval(() => setOverlayPage((page) => (page + 1) % pages), 5000) : null;
    const timer = window.setTimeout(() => {
      const latest = latestStateRef.current;
      const stage = stageRef.current;
      const bingoNow = (latest?.winners ?? []).some((item) => item.prizeType === "bingo");
      const hasWinners = (latest?.winners ?? []).length > 0;
      setOverlayPage(0);
      if (!stage || stage.gameId !== overlay.gameId) {
        setOverlay(null);
        return;
      }
      if (latest?.finished && hasWinners) {
        stage.stage = "result";
        setOverlay({ kind: "result", gameId: overlay.gameId });
        return;
      }
      if (bingoNow) {
        stage.stage = "winner";
        setOverlay({ kind: "winner", gameId: overlay.gameId });
        return;
      }
      stage.stage = "lineShown";
      setOverlay(null);
    }, 15000);
    return () => {
      if (rotate) window.clearInterval(rotate);
      window.clearTimeout(timer);
    };
  }, [overlay]);

  useEffect(() => {
    if (overlay?.kind !== "result") return;
    const snapshot = latestStateRef.current;
    const line = (snapshot?.winners ?? []).filter((item) => item.prizeType === "line");
    const bingo = (snapshot?.winners ?? []).filter((item) => item.prizeType === "bingo");
    const pages = Math.max(1, Math.ceil(Math.max(line.length, bingo.length) / 2));
    setOverlayPage(0);
    const rotate = pages > 1 ? window.setInterval(() => setOverlayPage((page) => (page + 1) % pages), 15000) : null;
    const timer = window.setTimeout(
      () => {
        const stage = stageRef.current;
        if (stage && stage.gameId === overlay.gameId) stage.stage = "done";
        setOverlay(null);
      },
      Math.max(2, pages) * 15000,
    );
    return () => {
      if (rotate) window.clearInterval(rotate);
      window.clearTimeout(timer);
    };
  }, [overlay]);

  useEffect(() => {
    if (drawStarted) return;
    const timer = window.setInterval(() => setPrizeIndex((previous) => (previous + 1) % 2), 5000);
    return () => window.clearInterval(timer);
  }, [drawStarted, boardGame?.id]);

  const phase =
    bingoSolved || finished
      ? "BINGO FINALIZADO"
      : lineDone
        ? "Jugando a Bingo"
        : drawStarted
          ? "Jugando a Línea"
          : null;

  return (
    <main className="min-h-screen bg-slate-950 p-3 text-white sm:p-6 min-[1800px]:p-8">
      <div className="mx-auto max-w-[1500px] min-[1800px]:max-w-[1900px]">
        {overlay?.kind === "line" && <WinnerCardsPopup type="line" cards={linePreviewCards} page={overlayPage} />}
        {overlay?.kind === "winner" && <WinnerCardsPopup type="bingo" cards={previewCards} page={overlayPage} />}
        {overlay?.kind === "result" && (
          <ResultPopup
            gameDate={game?.bingoAt}
            roomName={game?.roomName}
            line={resultLine}
            bingo={resultBingo}
            page={overlayPage}
          />
        )}

        {error && !state && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950 p-8 text-center">
            <div>
              <p className="text-3xl font-black text-rose-400">Vista OBS</p>
              <p className="mt-3 max-w-xl text-lg text-slate-300">{error}</p>
            </div>
          </div>
        )}

        <BingoBoardStage
          bingoAt={boardGame?.bingoAt}
          phase={phase}
          linePrize={boardGame?.linePrize}
          bingoPrize={boardGame?.bingoPrize}
          showBingoPrize={lineDone || (!drawStarted && prizeIndex === 1)}
          called={called}
          current={current}
          roomName={boardGame?.roomName}
          machineActive={drawStarted}
          emptyOverlay={
            state && !boardGame ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-950/70 text-center">
                <p className="text-2xl font-black uppercase tracking-[0.35em] text-cyan-300">Próxima jugada en</p>
                <p className="text-7xl font-black tabular-nums text-amber-400 sm:text-8xl">{nextGameCountdown}</p>
                {nextGame?.bingoAt && (
                  <p className="max-w-2xl text-xl font-bold text-slate-200">
                    {formatDate(nextGame.bingoAt)} - {formatTime(nextGame.bingoAt)}
                    {nextGame.name ? ` · ${nextGame.name}` : ""}
                  </p>
                )}
              </div>
            ) : null
          }
        />
      </div>
    </main>
  );
}
