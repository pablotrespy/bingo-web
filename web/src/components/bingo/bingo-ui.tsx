"use client";

// Fuente única de verdad visual del tablero de bingo.
// La usan tanto la página del tablero (mesa-control) como la vista OBS:
// si hay que cambiar un color, un popup o un cartón, se cambia solo aquí.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import NeumaticBallMachine from "@/app/organizations/[id]/locals/[localId]/tablero/NeumaticBallMachine";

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

function computeTubeLayout(count: number, width: number, height: number): TubeLayout | null {
  if (width <= 0 || height <= 0) return null;
  const availableWidth = width - LEFT - RIGHT - HPAD * 2;
  const verticalInner = height - VTOP - VBOTTOM - VPAD * 2;
  let ball = BALL_MAX;
  let pitch = BALL_MAX + GAP;
  let horizontalCount = 0;
  let rows = 0;
  for (let size = BALL_MAX; size >= BALL_MIN; size -= 2) {
    const candidatePitch = size + GAP;
    const candidateHorizontal = Math.floor((availableWidth + GAP) / candidatePitch);
    const candidateRows = Math.floor((verticalInner + GAP) / candidatePitch);
    ball = size;
    pitch = candidatePitch;
    horizontalCount = candidateHorizontal;
    rows = candidateRows;
    if (candidateHorizontal > 0 && candidateRows > 0 && candidateHorizontal + MAX_COLUMNS * candidateRows >= count) {
      break;
    }
  }
  horizontalCount = Math.max(1, horizontalCount);
  rows = Math.max(1, rows);
  const fullRow = count >= horizontalCount && horizontalCount > 1;
  const horizontalPitch = fullRow ? (availableWidth - ball) / (horizontalCount - 1) : pitch;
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
  const columns = Math.min(MAX_COLUMNS, Math.max(2, Math.ceil(remaining / rows)));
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

export type BingoGrid = (number | null)[][];

export type BingoWinnerCard = {
  cardNumber: number;
  grid: BingoGrid;
  called: number[];
};

export type BingoResultCard = {
  cardNumber: number;
  prize: number;
  grid?: BingoGrid | null;
  called?: number[];
};

export const formatMoney = (value: string | number | null | undefined) =>
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Number(value) || 0);

export const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("es-CO", {
    timeZone: "America/Bogota",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

export const formatTime = (value: string) =>
  new Date(value)
    .toLocaleTimeString("es-CO", {
      timeZone: "America/Bogota",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(/\s/g, " ")
    .trim();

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
  grid?: BingoGrid | null;
  called?: number[];
  cardCount: number;
}) {
  const calledNumbers = Array.isArray(called) ? called : [];
  const calledSet = new Set(calledNumbers);
  const lastCalled = calledNumbers[calledNumbers.length - 1];
  return (
    <div className={`rounded-lg bg-white ${cardCount === 1 ? "mx-auto w-full max-w-4xl" : ""}`}>
      <p className={`mb-2 text-center font-black text-black ${cardCount === 1 ? "text-4xl" : "text-3xl"}`}>
        Cartón {cardNumber} · $ {formatMoney(prize)}
      </p>
      {Array.isArray(grid)
        ? grid.map((row, rowIndex) => {
            const rowNumbers = row.filter((n): n is number => n !== null && n !== undefined);
            const winningRow = type === "line" && rowNumbers.length === 5 && rowNumbers.every((n) => calledSet.has(n));
            return (
              <div key={rowIndex} className="grid grid-cols-9 gap-0">
                {row.map((n, col) => {
                  const isCalled = n !== null && n !== undefined && calledSet.has(n);
                  const belongsToPrize = isCalled && (type === "bingo" || winningRow);
                  const isLastCalled = belongsToPrize && n === lastCalled;
                  return (
                    <span
                      key={`${rowIndex}-${col}`}
                      className={`flex ${cardCount === 1 ? "aspect-square" : "h-16 md:h-20"} items-center justify-center border border-black font-black ${
                        n === null || n === undefined
                          ? "bg-white text-blue-700"
                          : isLastCalled
                            ? "bg-red-500 text-white"
                            : belongsToPrize
                              ? "bg-blue-500 text-white"
                              : isCalled
                                ? "bg-emerald-500 text-white"
                                : "bg-white text-slate-950"
                      }`}
                      style={{
                        fontSize: cardCount === 1 ? "clamp(1.6rem, 4.4vw, 4.5rem)" : "clamp(1.15rem, 2.3vw, 2.6rem)",
                        lineHeight: 1,
                      }}
                    >
                      {n ?? "🌐"}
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

function WinnerCard({ type, card, cardCount }: { type: "line" | "bingo"; card: BingoWinnerCard; cardCount: number }) {
  const calledNumbers = Array.isArray(card.called) ? card.called : [];
  const calledSet = new Set(calledNumbers);
  const lastCalled = calledNumbers[calledNumbers.length - 1];
  return (
    <div
      className={`w-full rounded-xl border-2 border-cyan-400/60 bg-white ${
        cardCount === 1 ? "max-w-2xl md:max-w-6xl" : "md:w-[calc(50%-0.625rem)]"
      }`}
    >
      <p className={`mb-2 text-center font-black text-black ${cardCount === 1 ? "text-4xl" : "text-2xl"}`}>
        Cartón {card.cardNumber}
      </p>
      {card.grid.map((row, rowIndex) => {
        const rowNumbers = row.filter((n): n is number => n !== null && n !== undefined);
        const winningRow = type === "line" && rowNumbers.length === 5 && rowNumbers.every((n) => calledSet.has(n));
        return (
          <div key={rowIndex} className="grid grid-cols-9 gap-0">
            {row.map((n, col) => {
              const isCalled = n !== null && n !== undefined && calledSet.has(n);
              const belongsToPrize = isCalled && (type === "bingo" || winningRow);
              const isLastCalled = belongsToPrize && n === lastCalled;
              return (
                <span
                  key={`${rowIndex}-${col}`}
                  className={`flex ${cardCount === 1 ? "aspect-square" : "h-16 md:h-20"} items-center justify-center rounded-none border border-black font-black ${
                    n === null || n === undefined
                      ? "bg-white text-blue-700"
                      : isLastCalled
                        ? "bg-red-500 text-white"
                        : belongsToPrize
                          ? "bg-blue-500 text-white"
                          : isCalled
                            ? "bg-emerald-500 text-white"
                            : "bg-white text-slate-950"
                  }`}
                  style={{
                    fontSize: cardCount === 1 ? "clamp(1.6rem, 5.6vw, 5.5rem)" : "clamp(1.1rem, 2.3vw, 2.6rem)",
                    lineHeight: 1,
                  }}
                >
                  {n ?? "🌐"}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function WinnerCardsPopup({
  type,
  cards,
  page,
}: {
  type: "line" | "bingo";
  cards: BingoWinnerCard[];
  page: number;
}) {
  if (!cards.length) return null;
  const pages = Math.max(1, Math.ceil(cards.length / 2));
  const currentPage = Math.min(page, pages - 1);
  const visible = cards.slice(currentPage * 2, currentPage * 2 + 2);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <div className="max-h-[94vh] w-full max-w-7xl overflow-y-auto rounded-2xl border-2 border-yellow-400 bg-slate-950 p-4 text-white sm:p-5">
        <h2 className="text-center text-3xl font-black text-yellow-300 sm:text-4xl">
          {type === "line" ? "PREMIO DE LÍNEA" : "PREMIO DE BINGO"}
        </h2>
        <p className="mt-2 text-center text-xl font-black text-cyan-300">
          Cartones ganadores: {cards.map((card) => card.cardNumber).join(", ")}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-5">
          {visible.map((card) => (
            <WinnerCard key={card.cardNumber} type={type} card={card} cardCount={visible.length} />
          ))}
        </div>
        {pages > 1 && (
          <p className="mt-4 text-center text-sm font-bold uppercase tracking-widest text-slate-500">
            Página {currentPage + 1} de {pages}
          </p>
        )}
      </div>
    </div>
  );
}

export function ResultPopup({
  gameDate,
  roomName,
  line,
  bingo,
  page,
}: {
  gameDate?: string | null;
  roomName?: string | null;
  line: BingoResultCard[];
  bingo: BingoResultCard[];
  page: number;
}) {
  const linePages = Math.max(1, Math.ceil(line.length / 2));
  const bingoPages = Math.max(1, Math.ceil(bingo.length / 2));
  const pageCount = Math.max(linePages, bingoPages);
  const linePage = Math.min(page, linePages - 1);
  const bingoPage = Math.min(page, bingoPages - 1);
  const lineCards = line.slice(linePage * 2, linePage * 2 + 2);
  const bingoCards = bingo.slice(bingoPage * 2, bingoPage * 2 + 2);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-3 sm:p-5">
      <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-2xl border-4 border-yellow-400 bg-slate-950 p-4 text-white shadow-2xl sm:p-5">
        <h2 className="text-center text-4xl font-black text-[#FFD700] sm:text-5xl">RESULTADO DEL BINGO</h2>
        <p className="mt-2 text-center text-xl text-cyan-300 sm:text-2xl">
          {gameDate ? `${formatDate(gameDate)} - ${formatTime(gameDate)}` : ""}
          {roomName ? ` · Sala: ${roomName}` : ""}
        </p>
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border border-emerald-400 p-2 sm:p-3">
            <h3 className="text-2xl font-black text-emerald-300 sm:text-3xl">Ganadores de línea</h3>
            {line.length ? (
              <div className={lineCards.length > 1 ? "mt-2 grid gap-2 md:grid-cols-2" : "mt-2"}>
                {lineCards.map((item) => (
                  <ResultCardGrid
                    key={item.cardNumber}
                    type="line"
                    cardNumber={item.cardNumber}
                    prize={item.prize}
                    grid={item.grid}
                    called={item.called}
                    cardCount={lineCards.length}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xl text-slate-400">Sin ganadores registrados</p>
            )}
          </div>
          <div className="rounded-xl border border-yellow-400 p-2 sm:p-3">
            <h3 className="text-2xl font-black text-yellow-300 sm:text-3xl">Ganadores de bingo</h3>
            {bingo.length ? (
              <div className={bingoCards.length > 1 ? "mt-2 grid gap-2 md:grid-cols-2" : "mt-2"}>
                {bingoCards.map((item) => (
                  <ResultCardGrid
                    key={item.cardNumber}
                    type="bingo"
                    cardNumber={item.cardNumber}
                    prize={item.prize}
                    grid={item.grid}
                    called={item.called}
                    cardCount={bingoCards.length}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xl text-slate-400">Sin ganadores registrados</p>
            )}
          </div>
        </div>
        {pageCount > 1 && (
          <p className="mt-4 text-center text-sm font-bold uppercase tracking-widest text-slate-500">
            Página {Math.min(page + 1, pageCount)} de {pageCount}
          </p>
        )}
      </div>
    </div>
  );
}

export function BingoBoardStage({
  bingoAt,
  phase,
  phaseNote,
  linePrize,
  bingoPrize,
  showBingoPrize,
  called,
  current,
  roomName,
  machineActive,
  startCountdown,
  emptyOverlay,
  showRoomName = true,
  voiceEnabled,
  onToggleVoice,
}: {
  bingoAt?: string | null;
  phase?: string | null;
  phaseNote?: string | null;
  linePrize?: string | number | null;
  bingoPrize?: string | number | null;
  showBingoPrize: boolean;
  called: number[];
  current: number | null;
  roomName?: string | null;
  machineActive: boolean;
  startCountdown?: number | null;
  emptyOverlay?: ReactNode;
  showRoomName?: boolean;
  voiceEnabled?: boolean;
  onToggleVoice?: () => void;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = sectionRef.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const tubeBalls = useMemo(() => called.slice(-9).reverse(), [called]);
  const layout = useMemo(
    () => computeTubeLayout(tubeBalls.length, size.width, size.height),
    [tubeBalls.length, size.width, size.height],
  );
  const verticalWidth = layout
    ? layout.columns * layout.pitch - layout.gap + VPAD * 2
    : 2 * (BALL_MAX + GAP) - GAP + VPAD * 2;
  const lastCalled = called[called.length - 1];
  const lastBallIndex = called.length - 1;

  return (
    <section
      ref={sectionRef}
      className="relative overflow-hidden rounded-2xl border-2 border-[#00D9FF] bg-[#030B19] p-4 pt-40 pr-24 shadow-[0_0_42px_rgba(0,217,255,.42),inset_0_0_40px_rgba(0,123,255,.14)] sm:p-6 sm:pt-44 sm:pr-[168px]"
      style={{
        backgroundImage:
          "radial-gradient(circle at 7% 18%, rgba(0,217,255,.08), transparent 24%), radial-gradient(circle at 73% 0%, rgba(0,123,255,.38), transparent 30%), radial-gradient(circle at 94% 76%, rgba(255,215,0,.22), transparent 25%), linear-gradient(135deg, transparent 0%, transparent 31%, rgba(0,217,255,.35) 31.2%, rgba(0,217,255,.35) 31.5%, transparent 31.8%, transparent 67%, rgba(255,215,0,.28) 67.2%, rgba(255,215,0,.28) 67.5%, transparent 67.8%), linear-gradient(180deg, #081425 0%, #030B19 52%, #02060D 100%)",
      }}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-100">
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 1200 760" preserveAspectRatio="none" fill="none">
          <defs>
            <filter id="boardBeamGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="10" /></filter>
            <filter id="boardBeamSoft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" /></filter>
          </defs>
          <path d="M-120 170 C120 300 185 280 320 125 C420 10 500 10 690 90" stroke="#007BFF" strokeOpacity=".5" strokeWidth="34" filter="url(#boardBeamGlow)" />
          <path d="M-120 170 C120 300 185 280 320 125 C420 10 500 10 690 90" stroke="#00D9FF" strokeOpacity=".9" strokeWidth="6" filter="url(#boardBeamSoft)" />
          <path d="M-120 170 C120 300 185 280 320 125 C420 10 500 10 690 90" stroke="#D9FBFF" strokeOpacity=".95" strokeWidth="2" />
          <path d="M-100 500 C90 420 180 455 290 590 C390 710 510 720 690 600" stroke="#007BFF" strokeOpacity=".42" strokeWidth="28" filter="url(#boardBeamGlow)" />
          <path d="M-100 500 C90 420 180 455 290 590 C390 710 510 720 690 600" stroke="#00D9FF" strokeOpacity=".85" strokeWidth="5" filter="url(#boardBeamSoft)" />
          <path d="M-100 500 C90 420 180 455 290 590 C390 710 510 720 690 600" stroke="#B9F7FF" strokeOpacity=".9" strokeWidth="2" />
          <path d="M760 120 C900 80 980 150 1080 260 C1150 335 1210 350 1330 300" stroke="#007BFF" strokeOpacity=".62" strokeWidth="18" filter="url(#boardBeamGlow)" />
          <path d="M760 120 C900 80 980 150 1080 260 C1150 335 1210 350 1330 300" stroke="#00D9FF" strokeOpacity=".78" strokeWidth="3" filter="url(#boardBeamSoft)" />
          <path d="M760 120 C900 80 980 150 1080 260 C1150 335 1210 350 1330 300" stroke="#D9FBFF" strokeOpacity=".8" strokeWidth="1.2" />
          <path d="M720 560 C850 500 940 520 1030 600 C1110 670 1200 650 1320 560" stroke="#FFD700" strokeOpacity=".5" strokeWidth="12" filter="url(#boardBeamGlow)" />
          <path d="M720 560 C850 500 940 520 1030 600 C1110 670 1200 650 1320 560" stroke="#FFD84D" strokeOpacity=".72" strokeWidth="2" filter="url(#boardBeamSoft)" />
          <path d="M780 210 C900 190 970 220 1060 300 C1140 370 1210 390 1320 360" stroke="#168BFF" strokeOpacity=".55" strokeWidth="1.5" />
        </svg>
        <span className="absolute left-[8%] top-[16%] h-32 w-32 rounded-full bg-cyan-400/10 blur-3xl" />
        <span className="absolute left-[42%] top-[2%] h-44 w-44 rounded-full bg-blue-500/10 blur-3xl" />
        <span className="absolute right-[18%] bottom-[8%] h-40 w-40 rounded-full bg-amber-300/10 blur-3xl" />
        <span className="absolute right-[4%] top-[36%] h-36 w-36 rounded-full bg-fuchsia-500/5 blur-3xl" />
      </div>
      <div className="pointer-events-none absolute right-16 top-4 z-30 text-right">
        {bingoAt && (
          <p className="text-3xl font-black text-cyan-300 min-[1800px]:text-4xl">
            {formatDate(bingoAt)} - {formatTime(bingoAt)}
          </p>
        )}
        {phase && (
          <div className="mt-1 flex flex-col items-end">
            <p className="inline-block rounded-xl border-2 border-[#00D9FF] bg-[linear-gradient(180deg,#0b2744_0%,#020817_100%)] px-6 py-2.5 text-2xl font-black uppercase tracking-widest text-[#FFD700] shadow-[0_0_22px_rgba(0,217,255,.42),inset_0_0_14px_rgba(0,217,255,.18)] min-[1800px]:px-8 min-[1800px]:py-3 min-[1800px]:text-3xl">
              {phase}
            </p>
            {phaseNote && (
              <p className="mt-2 text-right text-sm font-black tracking-[0.35em] text-amber-300 [text-shadow:0_0_14px_rgba(251,191,36,.35)] min-[1800px]:text-base">
                {phaseNote}
              </p>
            )}
          </div>
        )}
      </div>

      {emptyOverlay}

      {startCountdown != null && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 text-center">
          <div>
            <p className="text-3xl font-black uppercase tracking-[0.25em] text-cyan-300">El bingo comienza en</p>
            <p className="mt-2 text-8xl font-black tabular-nums text-amber-400">{startCountdown}</p>
          </div>
        </div>
      )}

      <div
        className="pointer-events-none absolute bottom-10 right-[10px] z-10 flex flex-col items-center justify-start gap-1"
        style={{ top: "180px", width: verticalWidth + 22 }}
      >
        {tubeBalls.map((number, index) => (
          <span
            key={`${number}-${lastBallIndex - index}`}
            className={`flex aspect-square shrink-0 items-center justify-center rounded-full font-black ${
              index === 0
                ? "border-red-200 bg-[radial-gradient(circle_at_30%_25%,#ff7b87,#e50920_58%,#8f0010)] text-white shadow-[inset_-8px_-8px_14px_rgba(80,0,0,.28),inset_5px_5px_10px_rgba(255,255,255,.35),0_0_18px_rgba(229,9,32,.45)] ring-1 ring-red-300"
                : `border border-white/90 bg-[radial-gradient(circle_at_30%_25%,#ffffff,#f8fafc_55%,#cbd5e1)] shadow-[inset_-8px_-8px_14px_rgba(15,23,42,.12),inset_5px_5px_10px_rgba(255,255,255,.8),0_0_12px_rgba(255,255,255,.12)] ring-1 ring-slate-300/80 ${
                    number <= 20 ? "text-blue-700" : number <= 40 ? "text-red-600" : number <= 60 ? "text-emerald-700" : "text-rose-800"
                  }`
            } ${index === 0 ? "bingo-ball-enter" : ""}`}
            style={{ width: 80, height: 80, fontSize: 46 }}
          >
            {number}
          </span>
        ))}
      </div>
      {onToggleVoice && (
        <button
          type="button"
          aria-label={voiceEnabled ? "Silenciar voz" : "Activar voz"}
          title={voiceEnabled ? "Silenciar voz" : "Activar voz"}
          onClick={onToggleVoice}
          className="absolute bottom-4 right-5 z-30 flex h-12 w-12 items-center justify-center rounded-full border-2 border-cyan-300 bg-slate-950/95 text-2xl shadow-[0_0_22px_rgba(0,217,255,.35)] transition hover:bg-cyan-400/15 focus:outline-none focus:ring-2 focus:ring-cyan-300 focus:ring-offset-2 focus:ring-offset-slate-950"
        >
          {voiceEnabled ? "🔊" : "🔇"}
        </button>
      )}

      <div className="pointer-events-none absolute inset-x-6 top-8 z-20 flex h-24 items-center">
        <div className="absolute left-[37%] flex -translate-x-1/2 items-center gap-4">
          <div className="relative flex min-h-[112px] min-w-[300px] max-w-[32vw] items-center justify-center overflow-hidden rounded-2xl border-2 border-[#FFD700] bg-[radial-gradient(circle_at_50%_0%,rgba(255,215,0,.24),transparent_48%),linear-gradient(180deg,#101522_0%,#02060D_100%)] px-8 py-5 text-center shadow-[0_0_30px_rgba(255,215,0,.42),0_10px_60px_rgba(250,204,21,.28),inset_0_0_20px_rgba(255,215,0,.12)]">
            {showBingoPrize ? (
              <div>
                <p className="text-base font-black uppercase tracking-[0.4em] text-yellow-300">PREMIO BINGO</p>
                <p className="mt-1 text-5xl font-black text-red-500 sm:text-6xl">
                  {bingoPrize != null ? `$ ${formatMoney(bingoPrize)}` : "$ --"}
                </p>
              </div>
            ) : (
              <div>
                <p className="text-base font-black uppercase tracking-[0.4em] text-yellow-300">PREMIO LÍNEA</p>
                <p className="mt-1 text-5xl font-black text-red-500 sm:text-6xl">
                  {linePrize != null ? `$ ${formatMoney(linePrize)}` : "$ --"}
                </p>
              </div>
            )}
          </div>
          <div className="absolute left-[calc(50%+250px)] flex items-center gap-2 sm:left-[calc(50%+280px)]">
            <div className="flex min-h-[120px] min-w-[190px] flex-col justify-center rounded-xl border-2 border-[#00D9FF] bg-[linear-gradient(180deg,#081425_0%,#02060D_100%)] px-8 py-6 text-center shadow-[0_0_26px_rgba(0,217,255,.38),inset_0_0_18px_rgba(0,217,255,.14)]">
              <p className="text-lg font-black text-yellow-300">B. Cantada</p>
              <p className="mt-1 text-6xl font-black text-red-500">{called.length}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[260px_1fr] min-[1800px]:grid-cols-[340px_1fr]">
        <aside className={`relative z-10 order-first flex translate-x-0 flex-col items-center gap-3 lg:items-center ${showRoomName ? "pt-12" : "pt-12"}`}>
          <NeumaticBallMachine active={machineActive} current={current} resetKey={bingoAt ?? null} />
          {showRoomName ? (
            <div className="mt-1 w-[260px] max-w-[260px] rounded-xl border border-slate-500 bg-[#0b1f3a] px-2 py-2 text-center font-sans text-5xl font-black leading-tight tracking-tight whitespace-nowrap text-amber-400">
              {roomName ?? ""}
            </div>
          ) : null}
        </aside>
        <div className="relative z-10 grid grid-cols-10 gap-0 overflow-hidden rounded-xl border-2 border-[#00D9FF] bg-[#030609]">
          {Array.from({ length: 90 }, (_, index) => index + 1).map((number) => (
            <div
              key={number}
              className={`flex items-center justify-center border border-[#007BFF]/70 px-0 py-[8px] font-black leading-none ${
                number === lastCalled
                  ? "bg-[#E50920] text-white"
                  : called.includes(number)
                    ? "bg-[#FFCF00] text-black"
                    : "bg-[#030609] text-[#F5F8FF]"
              }`}
              style={{ fontSize: "clamp(1.5rem, 3.5vw, 5rem)" }}
            >
              {number}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
