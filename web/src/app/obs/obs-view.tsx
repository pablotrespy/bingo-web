"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import NeumaticBallMachine from "../organizations/[id]/locals/[localId]/tablero/NeumaticBallMachine";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

const OBS_AUDIO_BASE = "/audio/obs";
const numberClip = (number: number) =>
  `${OBS_AUDIO_BASE}/n${String(number).padStart(2, "0")}.wav`;
const LINE_CLIP = `${OBS_AUDIO_BASE}/linea.wav`;
const BINGO_CLIP = `${OBS_AUDIO_BASE}/bingo.wav`;
const FINISHED_CLIP = `${OBS_AUDIO_BASE}/finalizado.wav`;
const SEGUIMOS_CLIP = `${OBS_AUDIO_BASE}/seguimos.wav`;

const BALL_MAX = 42;
const BALL_MIN = 28;
const GAP = 4;
const HPAD = 12;
const VPAD = 4;
const LEFT = 24;
const RIGHT = 8;
const STRIP_TOP = 16;
const STRIP_HEIGHT = 64;
const VTOP = 80;
const VBOTTOM = 24;
const MAX_COLUMNS = 3;

type BallPosition = { x: number; y: number };
type TubeLayout = {
  ball: number;
  gap: number;
  pitch: number;
  horizontalCount: number;
  rows: number;
  columns: number;
  positions: BallPosition[];
};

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
  notice?: string;
};

type Overlay = { kind: "winner" | "result"; gameId: string } | null;
type Stage = { gameId: string; stage: "idle" | "winner" | "result" | "done" };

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
        if (
          typeof DOMException !== "undefined" &&
          error instanceof DOMException &&
          error.name === "NotAllowedError"
        ) {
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

function computeTubeLayout(
  count: number,
  width: number,
  height: number,
): TubeLayout | null {
  if (width <= 0 || height <= 0) return null;
  const availableWidth = width - LEFT - RIGHT - HPAD * 2;
  const verticalInner = height - VTOP - VBOTTOM - VPAD * 2;
  let ball = BALL_MAX;
  let pitch = BALL_MAX + GAP;
  let horizontalCount = 0;
  let rows = 0;
  for (let size = BALL_MAX; size >= BALL_MIN; size -= 2) {
    const candidatePitch = size + GAP;
    const candidateHorizontal = Math.floor(
      (availableWidth + GAP) / candidatePitch,
    );
    const candidateRows = Math.floor((verticalInner + GAP) / candidatePitch);
    ball = size;
    pitch = candidatePitch;
    horizontalCount = candidateHorizontal;
    rows = candidateRows;
    if (
      candidateHorizontal > 0 &&
      candidateRows > 0 &&
      candidateHorizontal + MAX_COLUMNS * candidateRows >= count
    ) {
      break;
    }
  }
  horizontalCount = Math.max(1, horizontalCount);
  rows = Math.max(1, rows);
  const fullRow = count >= horizontalCount && horizontalCount > 1;
  const horizontalPitch = fullRow
    ? (availableWidth - ball) / (horizontalCount - 1)
    : pitch;
  const horizontalY = STRIP_TOP + (STRIP_HEIGHT - ball) / 2;
  const horizontalShown = Math.min(count, horizontalCount);
  const positions: BallPosition[] = [];
  for (let index = 0; index < horizontalShown; index += 1) {
    positions.push({ x: LEFT + HPAD + index * horizontalPitch, y: horizontalY });
  }
  for (let index = horizontalCount; index < count; index += 1) {
    const offset = index - horizontalCount;
    const column = Math.floor(offset / rows);
    const row = offset % rows;
    positions.push({
      x: width - RIGHT - VPAD - ball - column * pitch,
      y: VTOP + VPAD + row * pitch,
    });
  }
  const remaining = Math.max(0, count - horizontalCount);
  const columns = Math.min(
    MAX_COLUMNS,
    Math.max(2, Math.ceil(remaining / rows)),
  );
  return {
    ball,
    gap: GAP,
    pitch,
    horizontalCount,
    rows,
    columns,
    positions,
  };
}

const formatMoney = (value: string | number | null | undefined) =>
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(
    Number(value) || 0,
  );

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("es-CO", {
    timeZone: "America/Bogota",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString("es-CO", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

function normalizeGrid(
  grid: WinnerCard["grid"],
): (number | null)[][] | null {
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

function ResultCardGrid({
  type,
  cardNumber,
  prize,
  grid,
  called,
  cardCount,
}: {
  type: "line" | "bingo";
  cardNumber: number;
  prize: number;
  grid?: (number | null)[][] | null;
  called?: number[];
  cardCount: number;
}) {
  const calledNumbers = Array.isArray(called) ? called : [];
  const calledSet = new Set(calledNumbers);
  const lastCalled = calledNumbers[calledNumbers.length - 1];
  return (
    <div className="rounded-lg bg-white p-3">
      <p
        className={`mb-2 text-left font-black text-black ${
          cardCount === 1 ? "text-2xl" : "text-xl"
        }`}
      >
        Cartón {cardNumber} · $ {formatMoney(prize)}
      </p>
      {grid
        ? grid.map((row, rowIndex) => {
            const rowNumbers = row.filter(
              (n): n is number => n !== null && n !== undefined,
            );
            const winningRow =
              type === "line" &&
              rowNumbers.length === 5 &&
              rowNumbers.every((n) => calledSet.has(n));
            return (
              <div key={rowIndex} className="grid grid-cols-9 gap-0">
                {row.map((n, col) => {
                  const isCalled =
                    n !== null && n !== undefined && calledSet.has(n);
                  const red = isCalled && (type === "bingo" || winningRow);
                  const gold = red && n === lastCalled;
                  return (
                    <span
                      key={`${rowIndex}-${col}`}
                      className={`flex items-center justify-center border border-black font-black ${
                        cardCount === 1 ? "h-16 text-3xl" : "h-12 text-2xl"
                      } ${
                        n === null || n === undefined
                          ? "bg-white text-blue-700"
                          : gold
                            ? "bg-yellow-400 text-black"
                            : red
                              ? "bg-red-500 text-white"
                              : isCalled
                                ? "bg-emerald-500 text-slate-950"
                                : "bg-white text-slate-950"
                      }`}
                    >
                      {n ?? ""}
                    </span>
                  );
                })}
              </div>
            );
          })
        : null}
    </div>
  );
}

export default function ObsView({
  localId,
  roomId,
  token,
}: {
  localId: string;
  roomId: string;
  token: string;
}) {
  const [state, setState] = useState<ObsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [overlayPage, setOverlayPage] = useState(0);
  const [prizeIndex, setPrizeIndex] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const sectionRef = useRef<HTMLElement | null>(null);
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

  useEffect(() => {
    const element = sectionRef.current;
    if (!element) return;
    const update = () =>
      setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const game = state?.game ?? null;
  const draw = state?.draw ?? null;
  const finished = Boolean(state?.finished);
  const boardGame = finished ? null : game;
  const called = finished ? [] : (draw?.calledNumbers ?? []);
  const current = finished ? null : (draw?.current ?? null);
  const lineDone =
    !finished && draw?.lineBp != null && draw?.lineBc != null;
  const drawStarted =
    !finished && (Boolean(draw?.started) || called.length > 0);
  const winners = state?.winners ?? [];
  const bingoWinners = winners.filter((item) => item.prizeType === "bingo");
  const bingoSolved = bingoWinners.length > 0;

  const winnerGridMap = useMemo(() => {
    const map = new Map<number, (number | null)[][]>();
    for (const card of state?.winnerCards ?? []) {
      const grid = normalizeGrid(card.grid);
      if (grid) map.set(Number(card.cardNumber), grid);
    }
    return map;
  }, [state?.winnerCards]);

  const previewCards = useMemo(
    () =>
      bingoWinners
        .map((winner) => {
          const grid = winnerGridMap.get(Number(winner.cardNumber));
          return grid
            ? { cardNumber: Number(winner.cardNumber), grid }
            : null;
        })
        .filter(
          (card): card is { cardNumber: number; grid: (number | null)[][] } =>
            Boolean(card),
        ),
    [bingoWinners, winnerGridMap],
  );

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
  const linePages = Math.max(1, Math.ceil(resultLine.length / 2));
  const bingoPages = Math.max(1, Math.ceil(resultBingo.length / 2));
  const resultPageCount = Math.max(linePages, bingoPages);
  const linePage = Math.min(overlayPage, linePages - 1);
  const bingoPage = Math.min(overlayPage, bingoPages - 1);
  const resultLineCards = resultLine.slice(linePage * 2, linePage * 2 + 2);
  const resultBingoCards = resultBingo.slice(bingoPage * 2, bingoPage * 2 + 2);

  const previewPages = Math.max(1, Math.ceil(previewCards.length / 2));
  const previewPage = Math.min(overlayPage, previewPages - 1);
  const previewVisible = previewCards.slice(
    previewPage * 2,
    previewPage * 2 + 2,
  );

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
      if (stage.stage === "idle") {
        if (winners.length > 0) {
          stage.stage = "result";
          setOverlay({ kind: "result", gameId: sectionGameId });
        } else {
          stage.stage = "done";
        }
      }
      return;
    }
    if (bingoSolved && stage.stage === "idle") {
      stage.stage = "winner";
      setOverlay({ kind: "winner", gameId: sectionGameId });
    }
  }, [sectionGameId, finished, called.length, bingoSolved, winners.length]);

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
    const bingo = (snapshot?.winners ?? []).filter(
      (item) => item.prizeType === "bingo",
    );
    const gridMap = new Map<number, (number | null)[][]>();
    for (const card of snapshot?.winnerCards ?? []) {
      const grid = normalizeGrid(card.grid);
      if (grid) gridMap.set(Number(card.cardNumber), grid);
    }
    const count = bingo.filter((winner) =>
      gridMap.has(Number(winner.cardNumber)),
    ).length;
    const pages = Math.max(1, Math.ceil(count / 2));
    setOverlayPage(0);
    const rotate =
      pages > 1
        ? window.setInterval(
            () => setOverlayPage((page) => (page + 1) % pages),
            5000,
          )
        : null;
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
    if (overlay?.kind !== "result") return;
    const snapshot = latestStateRef.current;
    const line = (snapshot?.winners ?? []).filter(
      (item) => item.prizeType === "line",
    );
    const bingo = (snapshot?.winners ?? []).filter(
      (item) => item.prizeType === "bingo",
    );
    const pages = Math.max(
      1,
      Math.ceil(Math.max(line.length, bingo.length) / 2),
    );
    setOverlayPage(0);
    const rotate =
      pages > 1
        ? window.setInterval(
            () => setOverlayPage((page) => (page + 1) % pages),
            15000,
          )
        : null;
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
    const timer = window.setInterval(
      () => setPrizeIndex((previous) => (previous + 1) % 2),
      5000,
    );
    return () => window.clearInterval(timer);
  }, [drawStarted, boardGame?.id]);

  const tubeBalls = useMemo(
    () => called.slice(-8).reverse(),
    [called],
  );
  const layout = useMemo(
    () => computeTubeLayout(tubeBalls.length, size.width, size.height),
    [tubeBalls.length, size.width, size.height],
  );
  const verticalWidth = layout
    ? layout.columns * layout.pitch - layout.gap + VPAD * 2
    : 2 * (BALL_MAX + GAP) - GAP + VPAD * 2;

  const phase = finished
    ? null
    : lineDone
      ? "Jugando a Bingo"
      : drawStarted
        ? "Jugando a Línea"
        : null;

  return (
    <main className="min-h-screen bg-slate-950 p-3 text-white sm:p-6 min-[1800px]:p-8">
      <div className="mx-auto max-w-[1500px] min-[1800px]:max-w-[1900px]">
        {overlay?.kind === "winner" && previewVisible.length > 0 && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-5xl rounded-2xl border-2 border-yellow-400 bg-slate-950 p-5 text-white">
              <h2 className="text-center text-3xl font-black text-yellow-300">
                PREMIO DE BINGO
              </h2>
              <p className="mt-2 text-center text-cyan-300">
                Cartones ganadores:{" "}
                {previewCards.map((card) => card.cardNumber).join(", ")}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-5">
                {previewVisible.map((card) => {
                  const winner = bingoWinners.find(
                    (item) => Number(item.cardNumber) === card.cardNumber,
                  );
                  const calledNumbers = Array.isArray(winner?.calledNumbers)
                    ? winner?.calledNumbers
                    : [];
                  const calledSet = new Set(calledNumbers);
                  const lastCalled =
                    calledNumbers[calledNumbers.length - 1];
                  return (
                    <div
                      key={card.cardNumber}
                      className="w-full max-w-2xl rounded-xl border-2 border-cyan-400/60 bg-white p-6 md:w-[calc(50%-0.625rem)]"
                    >
                      <p className="mb-4 text-2xl font-black text-black">
                        Cartón {card.cardNumber}
                      </p>
                      {card.grid.map((row, rowIndex) => {
                        return (
                          <div
                            key={rowIndex}
                            className="grid grid-cols-9 gap-0"
                          >
                            {row.map((n, col) => {
                              const isCalled =
                                n !== null &&
                                n !== undefined &&
                                calledSet.has(n);
                              const gold = isCalled && n === lastCalled;
                              return (
                                <span
                                  key={`${rowIndex}-${col}`}
                                  className={`flex h-20 items-center justify-center rounded-none border border-black text-3xl font-black ${
                                    n === null || n === undefined
                                      ? "bg-white text-blue-700"
                                      : gold
                                        ? "bg-yellow-400 text-black"
                                        : isCalled
                                          ? "bg-red-500 text-white"
                                          : "bg-white text-slate-950"
                                  }`}
                                  style={{
                                    fontSize:
                                      previewVisible.length === 1
                                        ? "clamp(1.7rem, 3.4vw, 3.5rem)"
                                        : "clamp(1.15rem, 2vw, 2.1rem)",
                                    lineHeight: 1,
                                  }}
                                >
                                  {n ?? ""}
                                </span>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {overlay?.kind === "result" && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-6">
            <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-2xl border-4 border-yellow-400 bg-slate-950 p-6 text-white shadow-2xl sm:p-8">
              <h2 className="text-center text-4xl font-black text-yellow-300 sm:text-5xl">
                RESULTADO DEL BINGO
              </h2>
              <p className="mt-3 text-center text-xl text-cyan-300 sm:text-2xl">
                {game?.bingoAt
                  ? `${formatDate(game.bingoAt)} - ${formatTime(game.bingoAt)}`
                  : ""}
                {game?.roomName ? ` · Sala: ${game.roomName}` : ""}
              </p>
              <div className="mt-6 space-y-6">
                <div className="rounded-xl border border-emerald-400 p-5">
                  <h3 className="text-2xl font-black text-emerald-300 sm:text-3xl">
                    Ganadores de línea
                  </h3>
                  {resultLineCards.length ? (
                    <div
                      className={
                        resultLineCards.length > 1
                          ? "mt-3 grid gap-4 md:grid-cols-2"
                          : "mt-3"
                      }
                    >
                      {resultLineCards.map((item) => (
                        <ResultCardGrid
                          key={item.cardNumber}
                          type="line"
                          cardNumber={item.cardNumber}
                          prize={item.prize}
                          grid={item.grid}
                          called={item.called}
                          cardCount={resultLineCards.length}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xl text-slate-400">
                      Sin ganadores registrados
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-yellow-400 p-5">
                  <h3 className="text-2xl font-black text-yellow-300 sm:text-3xl">
                    Ganadores de bingo
                  </h3>
                  {resultBingoCards.length ? (
                    <div
                      className={
                        resultBingoCards.length > 1
                          ? "mt-3 grid gap-4 md:grid-cols-2"
                          : "mt-3"
                      }
                    >
                      {resultBingoCards.map((item) => (
                        <ResultCardGrid
                          key={item.cardNumber}
                          type="bingo"
                          cardNumber={item.cardNumber}
                          prize={item.prize}
                          grid={item.grid}
                          called={item.called}
                          cardCount={resultBingoCards.length}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xl text-slate-400">
                      Sin ganadores registrados
                    </p>
                  )}
                </div>
              </div>
              {resultPageCount > 1 && (
                <p className="mt-4 text-center text-sm font-bold uppercase tracking-widest text-slate-500">
                  Página {Math.min(overlayPage + 1, resultPageCount)} de{" "}
                  {resultPageCount}
                </p>
              )}
            </div>
          </div>
        )}

        {error && !state && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950 p-8 text-center">
            <div>
              <p className="text-3xl font-black text-rose-400">Vista OBS</p>
              <p className="mt-3 max-w-xl text-lg text-slate-300">{error}</p>
            </div>
          </div>
        )}

        <section
          ref={sectionRef}
          className="relative overflow-hidden rounded-2xl border-2 border-slate-400 bg-slate-900 p-4 pt-40 pr-24 shadow-none sm:p-6 sm:pt-44 sm:pr-[168px]"
        >
          <div className="pointer-events-none absolute right-16 top-4 z-30 text-right">
            {boardGame?.bingoAt && (
              <p className="text-2xl font-black text-cyan-300">
                {formatDate(boardGame.bingoAt)} - {formatTime(boardGame.bingoAt)}
              </p>
            )}
            {phase && (
              <p className="mt-1 rounded-lg bg-[#0b1f3a] px-3 py-1 text-xl font-black uppercase tracking-widest text-amber-400">
                {phase}
              </p>
            )}
          </div>

          <div
            className="pointer-events-none absolute bottom-10 right-[10px] z-10 flex flex-col items-center justify-start gap-1"
            style={{ top: "180px", width: verticalWidth + 22 }}
          >
            {tubeBalls.map((number, index) => (
              <span
                key={`${number}-${called.length - index}`}
                className={`flex aspect-square shrink-0 items-center justify-center rounded-full ${
                  index === 0
                    ? "bg-gradient-to-br from-red-400 via-red-600 to-red-700 ring-red-200/80"
                    : "bg-gradient-to-br from-orange-400 via-orange-500 to-orange-600 ring-orange-200/80"
                } font-black text-white shadow-lg ring-1 ${
                  index === 0 ? "bingo-ball-enter" : ""
                }`}
                style={{ width: 80, height: 80, fontSize: 46 }}
              >
                {number}
              </span>
            ))}
          </div>

          <div className="pointer-events-none absolute inset-x-6 top-8 z-20 flex h-24 items-center">
            <div className="absolute left-[37%] flex -translate-x-1/2 items-center gap-4">
              <div className="flex min-h-[112px] min-w-[300px] max-w-[32vw] items-center justify-center rounded-2xl border-2 border-yellow-400 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 px-8 py-5 text-center shadow-[0_10px_60px_rgba(250,204,21,0.25)]">
                {lineDone || (!drawStarted && prizeIndex === 1) ? (
                  <div>
                    <p className="text-base font-black uppercase tracking-[0.4em] text-yellow-300">
                      PREMIO BINGO
                    </p>
                    <p className="mt-1 text-5xl font-black text-red-500 sm:text-6xl">
                      {boardGame?.bingoPrize != null
                        ? `$ ${formatMoney(boardGame.bingoPrize)}`
                        : "$ --"}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-base font-black uppercase tracking-[0.4em] text-yellow-300">
                      PREMIO LÍNEA
                    </p>
                    <p className="mt-1 text-5xl font-black text-red-500 sm:text-6xl">
                      {boardGame?.linePrize != null
                        ? `$ ${formatMoney(boardGame.linePrize)}`
                        : "$ --"}
                    </p>
                  </div>
                )}
              </div>
              <div className="absolute left-[calc(50%+250px)] flex items-center gap-2 sm:left-[calc(50%+280px)]">
                <div className="flex min-h-[120px] min-w-[190px] flex-col justify-center rounded-xl border border-slate-700 bg-slate-950 px-8 py-6 text-center">
                  <p className="text-lg font-black text-yellow-300">
                    B. Cantada
                  </p>
                  <p className="mt-1 text-6xl font-black text-red-500">
                    {called.length}
                  </p>
                </div>
                <div
                  className="flex min-h-[120px] min-w-[190px] flex-col justify-center rounded-xl border border-slate-700 bg-slate-950 px-8 py-6 text-center"
                  style={{ display: "none" }}
                >
                  <p className="text-lg font-black text-yellow-300">B.T.</p>
                  <p className="mt-1 text-6xl font-black text-red-500">--</p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[260px_1fr] min-[1800px]:grid-cols-[340px_1fr]">
            <aside className="order-first flex translate-x-0 flex-col items-center gap-3 pt-12 lg:items-center">
              <NeumaticBallMachine active={drawStarted} current={current} />
              <div className="mt-1 w-[240px] max-w-[240px] rounded-xl border border-slate-500 bg-[#0b1f3a] px-0 py-1 text-center font-sans text-3xl font-black leading-tight tracking-tight whitespace-nowrap text-amber-400">
                {boardGame?.roomName ?? ""}
              </div>
            </aside>
            <div className="grid grid-cols-10 gap-0 overflow-hidden rounded-xl border-2 border-slate-300 bg-black">
              {Array.from({ length: 90 }, (_, index) => index + 1).map(
                (number) => (
                  <div
                    key={number}
                    className={`flex items-center justify-center border border-slate-700 px-0 py-[8px] font-black leading-none ${
                      number === called[called.length - 1]
                        ? "bg-[#D32F2F] text-[#A5F3FC]"
                        : called.includes(number)
                          ? "bg-[#FACC15] text-black"
                          : "bg-black text-slate-100"
                    }`}
                    style={{ fontSize: "clamp(1.5rem, 3.5vw, 5rem)" }}
                  >
                    {number}
                  </div>
                ),
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
