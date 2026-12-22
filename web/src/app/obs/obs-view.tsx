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
  wonAt?: string | null;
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
  replay?: boolean;
};

type Overlay = { kind: "line" | "winner" | "result"; gameId: string } | null;
type Stage = {
  gameId: string;
  stage: "idle" | "line" | "lineShown" | "winner" | "result" | "done";
};

type AudioItem =
  | { clip: string; speechFallback?: string }
  | { speech: string };

// Reproduce los audios de la vista OBS de a uno, para que los anuncios no se
// pisen entre sí (balota nueva justo cuando suena línea/bingo/fin). El anuncio
// de los cartones ganadores llega como WAV generado por la API, porque la
// fuente de navegador de OBS (CEF) no reproduce speechSynthesis; si ese audio
// falla, se usa la voz del navegador como respaldo.
class ObsAudioQueue {
  private queue: AudioItem[] = [];
  private cache = new Map<string, HTMLAudioElement>();
  private playing = false;
  private blocked = false;
  private enabled = true;

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    for (const element of this.cache.values()) {
      element.volume = enabled ? 1 : 0;
      if (!enabled) element.pause();
    }
    if (enabled) this.next();
  }

  play(urls: string[]) {
    const valid = urls.filter(Boolean);
    if (!valid.length) return;
    this.queue.push(...valid.map((clip) => ({ clip })));
    this.next();
  }

  announce(clip: string, speechFallback: string) {
    if (!clip && !speechFallback) return;
    this.queue.push(clip ? { clip, speechFallback } : { speech: speechFallback });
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
    if (!this.enabled || this.playing || this.blocked) return;
    const item = this.queue.shift();
    if (!item) return;
    if ("speech" in item) {
      this.speak(item.speech);
      return;
    }
    const element = this.element(item.clip);
    this.playing = true;
    let settled = false;
    let watchdog: number | null = null;
    const cleanup = () => {
      if (watchdog !== null) window.clearTimeout(watchdog);
      element.onended = null;
      element.onerror = null;
      this.playing = false;
    };
    const release = () => {
      if (settled) return;
      settled = true;
      cleanup();
      this.next();
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Si el WAV del anuncio no se pudo cargar, se intenta la voz del
      // navegador; en OBS quedará en silencio, pero no se traba la cola.
      if (item.speechFallback) this.speak(item.speechFallback);
      else this.next();
    };
    element.onended = release;
    element.onerror = fail;
    watchdog = window.setTimeout(fail, 30000);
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
        cleanup();
        if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "NotAllowedError") {
          // Autoplay bloqueado: se reintenta con el primer clic/tecla.
          this.blocked = true;
          this.queue.unshift(item);
        } else if (item.speechFallback) {
          this.speak(item.speechFallback);
        } else {
          this.next();
        }
      });
    }
  }

  private speak(message: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.next();
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "es-CO";
    utterance.rate = 0.85;
    this.playing = true;
    let settled = false;
    let watchdog: number | null = null;
    const release = () => {
      if (settled) return;
      settled = true;
      if (watchdog !== null) window.clearTimeout(watchdog);
      utterance.onend = null;
      utterance.onerror = null;
      this.playing = false;
      this.next();
    };
    utterance.onend = release;
    utterance.onerror = release;
    watchdog = window.setTimeout(release, Math.max(4000, message.length * 160));
    synth.speak(utterance);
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

// El tablero ya no habla: el anuncio sale solo por OBS. La fuente de navegador
// de OBS no reproduce speechSynthesis, así que el audio se genera en la API y
// se reproduce como WAV; la voz del navegador queda solo como respaldo.
function winnerAnnouncement(cards: number[]) {
  const numbers = cards.filter((number) => Number.isFinite(number));
  if (!numbers.length) return "";
  const label = numbers.length === 1 ? "Cartón ganador" : "Cartones ganadores";
  return `${label}: ${numbers.join(", ")}.`;
}

function announcementClip(type: "line" | "bingo", cards: number[], token: string) {
  const list = encodeURIComponent(cards.join(","));
  return `${API_URL}/obs/audio/announce?type=${type}&cards=${list}&token=${encodeURIComponent(token)}`;
}

// La repetición usa los datos guardados (orden de balotas y balota de
// línea/bingo). No hay marca de tiempo por balota, así que se regenera el
// ritmo del motor: 4 s por balota, marcada a los 3,5 s, pausa de 18 s desde
// el marcado en línea y popups de 15 s / resultado de 30 s mínimo.
type ReplayEvent = {
  at: number;
  kind: "current" | "called" | "line" | "lineEnd" | "resume" | "bingo" | "result" | "done";
  number?: number;
};

function buildReplayEvents(source: ObsState): ReplayEvent[] {
  const draw = source.draw;
  const numbers = (draw?.calledNumbers ?? [])
    .map(Number)
    .filter((number) => Number.isFinite(number) && number >= 1 && number <= 90);
  const lineWinners = (source.winners ?? []).filter((item) => item.prizeType === "line");
  const bingoWinners = (source.winners ?? []).filter((item) => item.prizeType === "bingo");
  // bc es la posición dentro de la secuencia (bp es el número de la balota).
  const lineAt = draw?.lineBc ?? null;
  const bingoAt = draw?.bingoBc ?? null;
  const events: ReplayEvent[] = [];
  let at = 0;
  let bingoScheduled = false;

  for (let index = 0; index < numbers.length; index += 1) {
    const position = index + 1;
    const markedAt = at + 3500;
    events.push({ at, kind: "current", number: numbers[index] });
    events.push({ at: markedAt, kind: "called", number: numbers[index] });
    const isBingoBall = bingoAt === position && bingoWinners.length > 0;
    if (lineAt === position && lineWinners.length > 0 && !isBingoBall) {
      events.push({ at: markedAt, kind: "line" });
      events.push({ at: markedAt + 15000, kind: "lineEnd" });
      // 15 s de cartón + "seguimos" + 500 ms: la siguiente balota sale a
      // los 18 s del marcado, igual que en el motor en vivo.
      at = markedAt + 18000;
      events.push({ at, kind: "resume" });
    } else if (isBingoBall) {
      bingoScheduled = true;
      events.push({ at: markedAt, kind: "bingo" });
      events.push({ at: markedAt + 15000, kind: "result" });
      const pages = Math.max(2, Math.ceil(Math.max(lineWinners.length, bingoWinners.length) / 2));
      at = markedAt + 15000 + pages * 15000;
      events.push({ at, kind: "done" });
    } else {
      at += 4000;
    }
  }
  if (!bingoScheduled && (lineWinners.length > 0 || bingoWinners.length > 0)) {
    const pages = Math.max(2, Math.ceil(Math.max(lineWinners.length, bingoWinners.length) / 2));
    events.push({ at, kind: "result" });
    events.push({ at: at + pages * 15000, kind: "done" });
  }
  return events.sort((a, b) => a.at - b.at);
}

function replayStateAt(source: ObsState, events: ReplayEvent[], elapsed: number): ObsState {
  const called: number[] = [];
  let current: number | null = null;
  let line = false;
  let bingo = false;
  let finished = false;
  for (const event of events) {
    if (event.at > elapsed) break;
    if (event.kind === "current") current = event.number ?? null;
    else if (event.kind === "called") {
      called.push(event.number ?? 0);
      current = null;
    } else if (event.kind === "line") line = true;
    else if (event.kind === "bingo") bingo = true;
    else if (event.kind === "result" || event.kind === "done") finished = true;
  }
  const winners = finished
    ? [...(source.winners ?? [])]
    : [
        ...(line ? (source.winners ?? []).filter((item) => item.prizeType === "line") : []),
        ...(bingo ? (source.winners ?? []).filter((item) => item.prizeType === "bingo") : []),
      ];
  const draw = source.draw;
  return {
    ...source,
    finished,
    draw: draw
      ? {
          ...draw,
          started: true,
          finished,
          current,
          calledNumbers: called,
          lineBp: line ? draw.lineBp : null,
          lineBc: line ? draw.lineBc : null,
          bingoBp: bingo ? draw.bingoBp : null,
          bingoBc: bingo ? draw.bingoBc : null,
        }
      : draw,
    winners,
    nextGame: null,
  };
}

function sameReplayState(previous: ObsState | null, next: ObsState) {
  if (!previous) return false;
  return (
    previous.finished === next.finished &&
    (previous.draw?.calledNumbers.length ?? 0) === (next.draw?.calledNumbers.length ?? 0) &&
    (previous.draw?.current ?? null) === (next.draw?.current ?? null) &&
    (previous.draw?.lineBp ?? null) === (next.draw?.lineBp ?? null) &&
    (previous.draw?.bingoBp ?? null) === (next.draw?.bingoBp ?? null) &&
    previous.winners.length === next.winners.length
  );
}

export default function ObsView({ localId, roomId, token, replayGameId = "" }: { localId: string; roomId: string; token: string; replayGameId?: string }) {
  const [state, setState] = useState<ObsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [overlayPage, setOverlayPage] = useState(0);
  const [prizeIndex, setPrizeIndex] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const [clockSkewMs, setClockSkewMs] = useState(0);
  const [replayIndex, setReplayIndex] = useState(-1);
  const [replayStarted, setReplayStarted] = useState(false);

  const stageRef = useRef<Stage | null>(null);
  const lastDrawRef = useRef<{
    gameId: string;
    finished: boolean;
    called: number;
  } | null>(null);
  const replaySourceRef = useRef<ObsState | null>(null);
  const replayTimerRef = useRef<number | null>(null);
  const isReplay = Boolean(replayGameId);
  const latestStateRef = useRef<ObsState | null>(null);
  latestStateRef.current = state;

  const audioRef = useRef<ObsAudioQueue | null>(null);
  const announcedRef = useRef<Set<string>>(new Set());
  const countdownRef = useRef<{ gameId: string | null; intro: boolean; last: number | null }>({
    gameId: null,
    intro: false,
    last: null,
  });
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
    if (!isReplay && ((!localId && !roomId) || !token)) {
      setError(
        "Faltan parámetros en la URL. Usa /obs?room=ID_DE_SALA&token=TOKEN (o local=ID_DE_LOCAL para salas físicas).",
      );
      return;
    }
    let cancelled = false;
    let inFlight = false;
    let timer: number | null = null;

    const schedule = (ms: number) => {
      if (cancelled || isReplay) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void load();
      }, ms);
    };

    const nextDelay = (data: ObsState | null) => {
      if (!data?.game) return 3000;
      const draw = data.draw;
      const hasActivity = Boolean(draw?.started) || (draw?.calledNumbers?.length ?? 0) > 0;
      if (hasActivity && !data.finished) return 1000;
      return 2000;
    };

    const load = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      let delay = 2000;
      try {
        const endpoint = isReplay
          ? `${API_URL}/obs/replay/${encodeURIComponent(replayGameId)}?token=${encodeURIComponent(token)}`
          : roomId
            ? `${API_URL}/obs/room/${encodeURIComponent(roomId)}?token=${encodeURIComponent(token)}`
            : `${API_URL}/obs/local/${encodeURIComponent(localId)}?token=${encodeURIComponent(token)}`;
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) {
          if (!cancelled) {
            setError(
              response.status === 401 || response.status === 503
                ? "Token de OBS inválido o no configurado en la API."
                : isReplay
                  ? "No se pudo cargar la repetición de la jugada."
                  : "No se pudo cargar el estado de la sala.",
            );
          }
          delay = 3000;
          return;
        }
        const data = (await response.json()) as ObsState;
        if (cancelled) return;
        if (isReplay) {
          // La repetición es una sola foto histórica: se reproduce en el
          // navegador con el mismo ritmo del motor, sin seguir sondeando OBS.
          replaySourceRef.current = data;
          setError(data.notice ?? null);
          setState(replayStateAt(data, buildReplayEvents(data), 0));
          setReplayStarted(true);
          return;
        }
        setState(data);
        setError(data.notice ?? null);
        delay = nextDelay(data);
      } catch {
        if (!cancelled) setError("Sin conexión con la API del bingo.");
        delay = 3000;
      } finally {
        inFlight = false;
        if (!cancelled && !isReplay) schedule(delay);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [localId, roomId, token, replayGameId, isReplay]);

  // Reproduce la jugada guardada con los mismos tiempos del sorteo en vivo.
  // Los efectos de audio/popups leen el estado resultante, así que no hace
  // falta duplicar lógica de anuncios: balotas, línea, bingo y resultado llegan
  // cuando el estado de repetición cambia.
  useEffect(() => {
    if (!isReplay || !replayStarted) return;
    const source = replaySourceRef.current;
    if (!source) return;
    const events = buildReplayEvents(source);
    if (!events.length) return;
    const lastAt = events[events.length - 1]?.at ?? 0;
    const startedAt = Date.now();
    const advance = () => {
      const elapsed = Date.now() - startedAt;
      const next = replayStateAt(source, events, elapsed);
      setState((previous) => (sameReplayState(previous, next) ? previous : next));
      if (elapsed > lastAt + 1000 && replayTimerRef.current !== null) {
        window.clearInterval(replayTimerRef.current);
        replayTimerRef.current = null;
      }
    };
    advance();
    replayTimerRef.current = window.setInterval(advance, 250);
    return () => {
      if (replayTimerRef.current !== null) {
        window.clearInterval(replayTimerRef.current);
        replayTimerRef.current = null;
      }
    };
  }, [isReplay, replayStarted]);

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
  const boardRemaining = boardGame?.bingoAt && serverNowMs > 0 ? Date.parse(boardGame.bingoAt) - serverNowMs : null;
  // Misma base que el overlay (floor): el audio se dispara en el mismo segundo
  // que muestra el cronómetro, evitando que la voz vaya un número atrasada.
  const startCountdown = !drawStarted && boardRemaining != null && boardRemaining >= 0 && boardRemaining < 7000
    ? Math.floor(boardRemaining / 1000)
    : null;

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
    // El popup no espera a que la balota quede marcada: en OBS el sondeo es de
    // 1 s y esa ventana es demasiado corta, así que se dispara con el premio.
    if (bingoSolved && (stage.stage === "idle" || stage.stage === "lineShown")) {
      stage.stage = "winner";
      setOverlay({ kind: "winner", gameId: sectionGameId });
      return;
    }
    if (lineSolved && !bingoSolved && stage.stage === "idle" && linePreviewCards.length > 0) {
      stage.stage = "line";
      setOverlay({ kind: "line", gameId: sectionGameId });
    }
  }, [sectionGameId, finished, called.length, current, bingoSolved, lineSolved, linePreviewCards.length, winners.length]);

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
      tracker.line = lineSolved;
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
      tracker.line = lineSolved;
      tracker.bingo = bingoSolved;
      return;
    }
    if (called.length < tracker.count) {
      // Se reinició el bolillero: no anunciar lo que ya no está.
      tracker.count = called.length;
      tracker.line = lineSolved;
      tracker.bingo = bingoSolved;
      return;
    }
    if (called.length > tracker.count) {
      // La lista de llamadas confirmadas es la fuente estable del audio en OBS.
      // No dependemos de `current`, porque esa balota puede desaparecer entre
      // dos sondeos mientras pasa al serpentín/tablero.
      const freshNumbers = called.slice(tracker.count);
      tracker.count = called.length;
      audio.play(freshNumbers.map(numberClip));
    }
    if (lineSolved && !tracker.line) {
      tracker.line = true;
      // "Seguimos para bingo" ya no se encola aquí: se reproduce al terminar
      // el popup de línea para que coincida con la reanudación del sorteo.
      // El audio de línea va con winners, igual que el cartón, para que no
      // pueda adelantarse al número recién cantado.
      audio.play([LINE_CLIP]);
    }
    if (bingoSolved && !tracker.bingo) {
      tracker.bingo = true;
      audio.play([BINGO_CLIP]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionGameId, finished, called.length, lineSolved, bingoSolved, winners.length]);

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
    const announcedCards = bingo
      .filter((winner) => gridMap.has(Number(winner.cardNumber)))
      .map((winner) => Number(winner.cardNumber));
    const announcementKey = `${overlay.gameId}:bingo:${announcedCards.join(",")}`;
    if (announcedCards.length && !announcedRef.current.has(announcementKey)) {
      announcedRef.current.add(announcementKey);
      getAudio().announce(
        announcementClip("bingo", announcedCards, token),
        winnerAnnouncement(announcedCards),
      );
    }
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
  }, [overlay, token]);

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
    const announcedCards = line
      .filter((winner) => gridMap.has(Number(winner.cardNumber)))
      .map((winner) => Number(winner.cardNumber));
    const announcementKey = `${overlay.gameId}:line:${announcedCards.join(",")}`;
    if (announcedCards.length && !announcedRef.current.has(announcementKey)) {
      announcedRef.current.add(announcementKey);
      getAudio().announce(
        announcementClip("line", announcedCards, token),
        winnerAnnouncement(announcedCards),
      );
    }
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
      // La voz "seguimos para bingo" suena al cerrar el popup de línea. La
      // extracción real la retoma el motor (pausa 19 s), así que el audio
      // termina antes de que vuelva a salir una balota.
      if (!bingoNow && !latest?.finished) getAudio().play([SEGUIMOS_CLIP]);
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
  }, [overlay, token]);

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

  // Cuenta regresiva de inicio en OBS (igual que mesa de control), para llamar
  // la atención antes de que arranque el sorteo automático.
  useEffect(() => {
    const gameId = boardGame?.id ?? null;
    const tracker = countdownRef.current;
    if (tracker.gameId !== gameId) {
      tracker.gameId = gameId;
      tracker.intro = false;
      tracker.last = null;
    }
    if (!gameId || drawStarted) return;
    const audio = getAudio();
    const clip = (params: string) =>
      `${API_URL}/obs/audio/announce?${params}&token=${encodeURIComponent(token)}`;
    // Intro unos segundos antes para que no tape los números 6..1.
    if (!tracker.intro && boardRemaining != null && boardRemaining >= 9000 && boardRemaining <= 12000) {
      tracker.intro = true;
      audio.play([clip("type=countdown-intro")]);
    }
    // 6..1 sincronizado con el MM:SS del overlay; 0 no se canta.
    if (startCountdown == null || startCountdown < 1 || startCountdown > 6) return;
    if (tracker.last !== startCountdown) {
      tracker.last = startCountdown;
      audio.play([clip(`type=countdown&n=${startCountdown}`)]);
    }
  }, [boardGame?.id, drawStarted, startCountdown, boardRemaining, token]);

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
        : state
          ? "ESPERANDO JUGADA"
          : null;

  const countdownTarget = !drawStarted ? (boardGame ?? (nextGame ? { bingoAt: nextGame.bingoAt ?? null, name: nextGame.name ?? null } : null)) : null;
  const countdownTargetRemaining = countdownTarget?.bingoAt && serverNowMs > 0 ? Date.parse(countdownTarget.bingoAt) - serverNowMs : null;
  const countdownTargetText = formatCountdown(countdownTargetRemaining);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_12%_0%,rgba(0,217,255,0.10),transparent_28%),radial-gradient(circle_at_88%_4%,rgba(255,215,0,0.06),transparent_24%),linear-gradient(180deg,#061120_0%,#030b19_48%,#02060d_100%)] p-3 text-white sm:p-6 min-[1800px]:p-8">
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

        {error && (!state || !state.game) && (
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
          phaseNote={isReplay ? "Repetición" : null}
          linePrize={boardGame?.linePrize}
          bingoPrize={boardGame?.bingoPrize}
          showBingoPrize={lineDone || (!drawStarted && prizeIndex === 1)}
          called={called}
          current={current}
          roomName={boardGame?.roomName}
          machineActive={Boolean(boardGame)}
          startCountdown={null}
          emptyOverlay={
            state && !drawStarted && countdownTarget?.bingoAt ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-950/25 text-center">
                <div className="flex aspect-[16/9] min-h-[300px] min-w-[480px] flex-col items-center justify-center rounded-2xl border-2 border-[#00D9FF] bg-[radial-gradient(circle_at_50%_0%,rgba(0,217,255,.2),transparent_52%),linear-gradient(180deg,rgba(8,20,37,.97),rgba(2,6,13,.97))] px-10 py-8 shadow-[0_0_30px_rgba(0,217,255,.4),0_0_70px_rgba(0,123,255,.2),inset_0_0_20px_rgba(0,217,255,.1)] sm:min-h-[360px] sm:min-w-[600px] min-[1800px]:min-h-[420px] min-[1800px]:min-w-[720px]">
                  <p className="text-3xl font-black uppercase tracking-[0.35em] text-[#FFD700] [text-shadow:0_0_14px_rgba(255,215,0,.45)] min-[1800px]:text-4xl">Próxima jugada en</p>
                  <p className="mt-1 text-8xl font-black tabular-nums text-[#E50920] [text-shadow:0_0_18px_rgba(229,9,32,.6)] sm:text-9xl">{countdownTargetText}</p>
                  <p className="mt-2 max-w-2xl text-2xl font-bold text-slate-100 min-[1800px]:text-3xl">
                    {formatDate(countdownTarget.bingoAt)} - {formatTime(countdownTarget.bingoAt)}
                  </p>
                </div>
              </div>
            ) : null
          }
        />
      </div>
    </main>
  );
}
