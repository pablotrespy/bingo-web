"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BingoBoardStage, ResultPopup, WinnerCardsPopup, formatDate, formatTime, type BingoResultCard } from "@/components/bingo/bingo-ui";

type WinnerPopup = {
  type: "line" | "bingo";
  gameId?: string;
  cards: { cardNumber: number; grid: (number | null)[][] }[];
  called: number[];
  expiresAt: number;
};

type ResultCard = BingoResultCard;
type ResultPopupData = {
  gameId: string;
  gameDate?: string;
  roomName?: string;
  line: ResultCard[];
  bingo: ResultCard[];
};

export default function TableroPage() {
  const params = useParams<{ id: string; localId: string }>();
  const [called, setCalled] = useState<number[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const currentRef = useRef<number | null>(null);
  currentRef.current = current;
  const [game, setGame] = useState<{
    linePrize?: string | number;
    bingoPrize?: string | number;
    bingoAt?: string;
    roomName?: string;
  } | null>(null);
  const [lineDone, setLineDone] = useState(false);
  const [drawStarted, setDrawStarted] = useState(false);
  const [drawFinished, setDrawFinished] = useState(false);
  const [resultPopup, setResultPopup] = useState<ResultPopupData | null>(null);
  const [resultPage, setResultPage] = useState(0);
  const [resultGameId, setResultGameId] = useState<string | null>(null);
  const [winnerPopup, setWinnerPopup] = useState<WinnerPopup | null>(null);
  const [prizeIndex, setPrizeIndex] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [winnerPage, setWinnerPage] = useState(0);
  const winnerPopupRef = useRef<WinnerPopup | null>(null);
  winnerPopupRef.current = winnerPopup;
  const winnerExpiresRef = useRef<number | null>(null);
  winnerExpiresRef.current = winnerPopup?.expiresAt ?? null;
  const activeGameIdRef = useRef<string | null>(null);
  const finishedGameIdRef = useRef<string | null>(null);
  const resultShownForRef = useRef<string | null>(null);
  const resultHideTimerRef = useRef<number | null>(null);
  const resultPageTimerRef = useRef<number | null>(null); // El tablero no selecciona jugada automáticamente: espera a que la mesa de control inicie el sorteo.
  useEffect(() => {
    if (!winnerPopup) {
      setWinnerPage(0);
      return;
    }
    setWinnerPage(0);
    const remaining = Math.max(0, winnerPopup.expiresAt - Date.now());
    const expiry = window.setTimeout(() => {
      setWinnerPopup(null);
      localStorage.removeItem(`bingo-winners-${params.localId}`);
      if (winnerPopup.type === "bingo")
        sessionStorage.setItem(`bingo-popup-closed-bingo-${params.localId}`, winnerPopup.gameId ?? "");
      if (winnerPopup.type === "line" && winnerPopup.gameId) {
        sessionStorage.setItem(`bingo-line-shown-${params.localId}`, winnerPopup.gameId);
      }
    }, remaining);
    if (winnerPopup.cards.length <= 2) return () => window.clearTimeout(expiry);
    const timer = window.setInterval(
      () => setWinnerPage((page) => (page + 1) % Math.ceil(winnerPopup.cards.length / 2)),
      5000,
    );
    return () => {
      window.clearTimeout(expiry);
      window.clearInterval(timer);
    };
  }, [winnerPopup, params.localId]);
  useEffect(() => {
    const syncActiveDraw = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const token = localStorage.getItem("bingo_access_token");
      fetch(`http://localhost:3000/games/local/${params.localId}/active-draw`, {
        headers: { Authorization: `Bearer ${token ?? ""}` },
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (data?.id) {
            const previousGameId = activeGameIdRef.current;
            const selectedStored = localStorage.getItem(`bingo-selected-game-${params.localId}`);
            const changed =
              (previousGameId && previousGameId !== data.id) ||
              (!previousGameId && !!selectedStored && selectedStored !== data.id);
            if (changed) {
              sessionStorage.removeItem(`bingo-popup-closed-bingo-${params.localId}`);
              sessionStorage.removeItem(`bingo-line-shown-${params.localId}`);
              localStorage.removeItem(`bingo-winners-${params.localId}`);
              if (resultHideTimerRef.current) {
                window.clearTimeout(resultHideTimerRef.current);
                resultHideTimerRef.current = null;
              }
              if (resultPageTimerRef.current) {
                window.clearInterval(resultPageTimerRef.current);
                resultPageTimerRef.current = null;
              }
              setWinnerPopup(null);
              setResultPopup(null);
              setResultPage(0);
              setResultGameId(null);
              resultShownForRef.current = null;
              setDrawFinished(false);
              finishedGameIdRef.current = null;
            }
            activeGameIdRef.current = data.id;
            localStorage.setItem(`bingo-selected-game-${params.localId}`, data.id);
            localStorage.setItem(`bingo-draw-game-${params.localId}`, data.id);
          } else {
            // No reutilizar datos locales de una jugada anterior al recargar.
            activeGameIdRef.current = "";
            setWinnerPopup(null);
            setResultPopup(null);
            setResultGameId(null);
            setResultPage(0);
            setCalled([]);
            setCurrent(null);
            setGame(null);
            setLineDone(false);
            setDrawStarted(false);
            setDrawFinished(false);
            resultShownForRef.current = null;
            localStorage.removeItem(`bingo-selected-game-${params.localId}`);
            localStorage.removeItem(`bingo-draw-game-${params.localId}`);
            localStorage.removeItem(`bingo-draw-${params.localId}`);
            localStorage.removeItem(`bingo-marked-${params.localId}`);
            localStorage.removeItem(`bingo-winners-${params.localId}`);
            localStorage.removeItem(`bingo-phase-${params.localId}`);
          }
        })
        .catch(() => undefined);
    };
    syncActiveDraw();
    const timer = window.setInterval(syncActiveDraw, 1000);
    return () => window.clearInterval(timer);
  }, [params.localId]);
  useEffect(() => {
    const syncServerWinner = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const gameId = localStorage.getItem(`bingo-selected-game-${params.localId}`);
      if (!gameId) return;
      const activeGameId = activeGameIdRef.current;
      if (activeGameId && gameId !== activeGameId) return;
      const token = localStorage.getItem("bingo_access_token");
      fetch(`http://localhost:3000/games/${gameId}/draw`, {
        headers: { Authorization: `Bearer ${token ?? ""}` },
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data) return;
          if (Boolean(data.finished)) {
            finishedGameIdRef.current = gameId;
            setCurrent(null);
            setCalled([]);
            setDrawStarted(false);
            setDrawFinished(true);
            setGame(null);
            localStorage.removeItem(`bingo-draw-${params.localId}`);
            localStorage.removeItem(`bingo-marked-${params.localId}`);
            localStorage.removeItem(`bingo-phase-${params.localId}`);
          }
          if (Boolean(data.finished) && (data.bingoBp == null || data.bingoBc == null)) {
            setWinnerPopup(null);
            setCurrent(null);
            localStorage.removeItem(`bingo-winners-${params.localId}`);
            sessionStorage.setItem(`bingo-popup-closed-bingo-${params.localId}`, gameId);
            return;
          }
          const lineDone = data.lineBp != null && data.lineBc != null;
          const bingoDone = data.bingoBp != null && data.bingoBc != null;
          if (!Boolean(data.finished) && !lineDone && !bingoDone) return;
          return Promise.all([
            fetch(`http://localhost:3000/games/${gameId}/winners`, {
              headers: { Authorization: `Bearer ${token ?? ""}` },
            }).then((response) => (response.ok ? response.json() : [])),
            fetch(`http://localhost:3000/games/${gameId}/winner-cards`, {
              headers: { Authorization: `Bearer ${token ?? ""}` },
            }).then((response) => (response.ok ? response.json() : [])),
          ]).then(([winners, cards]) => {
            const winnerRows = winners as {
              prizeType?: string;
              cardNumber: number;
              calledNumbers?: number[];
            }[];
            const bingoNumbers = winnerRows.filter((item) => item.prizeType === "bingo");
            const lineNumbers = winnerRows.filter((item) => item.prizeType === "line");
            const cardMap = new Map(
              (cards as { cardNumber: number; grid: (number | null)[][] | string }[]).map((card) => [
                Number(card.cardNumber),
                { ...card, grid: typeof card.grid === "string" ? JSON.parse(card.grid) : card.grid },
              ]),
            );
            const cardsFor = (rows: typeof winnerRows) =>
              rows
                .map((item) => cardMap.get(Number(item.cardNumber)))
                .filter((card): card is { cardNumber: number; grid: (number | null)[][] } => Boolean(card));
            const winnerCards = cardsFor(bingoNumbers);
            const lineCards = cardsFor(lineNumbers);
            const calledNumbers = Array.isArray(data.calledNumbers) ? data.calledNumbers : [];
            const lastCalledNumber = calledNumbers[calledNumbers.length - 1] ?? null;
            const drawShowsLastCalled =
              lastCalledNumber != null &&
              data.current != null &&
              Number(data.current) === Number(lastCalledNumber) &&
              Number(currentRef.current) === Number(lastCalledNumber);
            // El servidor publica el premio recién cuando la balota ganadora ya
            // está en calledNumbers, así que el cartón aparece después de cantarla.
            const lineBall = data.lineBp != null ? Number(data.lineBp) : null;
            const lineMarked =
              lineBall != null && calledNumbers.some((value: unknown) => Number(value) === lineBall);
            // El popup de línea lo resuelve el servidor: antes dependía de que la
            // mesa de control estuviera abierta y escribiera el localStorage, así
            // que con la mesa cerrada el tablero nunca lo mostraba.
            const lineShownGame = sessionStorage.getItem(`bingo-line-shown-${params.localId}`);
            if (!Boolean(data.finished) && !winnerCards.length && lineCards.length && lineMarked && lineShownGame !== gameId) {
              sessionStorage.setItem(`bingo-line-shown-${params.localId}`, gameId);
              window.setTimeout(() => {
                setWinnerPopup({
                  type: "line",
                  gameId,
                  cards: lineCards,
                  called: lineNumbers[0]?.calledNumbers ?? data.calledNumbers ?? [],
                  expiresAt: Date.now() + 15000,
                });
              }, 700);
            }
            // El bingo se anuncia cuando termina la pausa de celebración
            // (la balota deja de estar "en curso"), igual que en OBS.
            if (winnerCards.length && !Boolean(data.finished) && !drawShowsLastCalled) return;
            const closedGameId = sessionStorage.getItem(`bingo-popup-closed-bingo-${params.localId}`);
            if (winnerCards.length) {
              setDrawFinished(true);
              setResultGameId(gameId);
              // Al cargar otra jugada (o recargar), si el popup ya se cerró antes
              // igual mostramos el resumen final de esa misma jugada.
              if (closedGameId === gameId && resultShownForRef.current !== gameId) setResultGameId(gameId);
            }
            if (winnerCards.length && closedGameId !== gameId) {
              const previous = winnerPopupRef.current;
              const sameCards =
                previous?.type === "bingo" &&
                previous.cards.length === winnerCards.length &&
                previous.cards.every((card, index) => card.cardNumber === winnerCards[index]?.cardNumber);
              if (!sameCards)
                setWinnerPopup({
                  type: "bingo",
                  gameId,
                  cards: winnerCards,
                  called: bingoNumbers[0]?.calledNumbers ?? data.calledNumbers ?? [],
                  expiresAt: Date.now() + 15000,
                });
            }
          });
        })
        .catch(() => undefined);
    };
    syncServerWinner();
    const timer = window.setInterval(syncServerWinner, 1000);
    return () => window.clearInterval(timer);
  }, [params.localId]);
  useEffect(() => {
    if (!resultGameId) return;
    const gameId = resultGameId;
    if (resultShownForRef.current === gameId) return;
    const activeGameId = activeGameIdRef.current;
    if (activeGameId && activeGameId !== gameId) return;
    const winnerExpiresAt = winnerExpiresRef.current;
    const delay = winnerExpiresAt ? Math.max(0, winnerExpiresAt - Date.now()) + 400 : 20000;
    const token = localStorage.getItem("bingo_access_token");
    const timer = window.setTimeout(() => {
      Promise.all([
        fetch(`http://localhost:3000/games/${gameId}/winners`, {
          headers: { Authorization: `Bearer ${token ?? ""}` },
          cache: "no-store",
        }).then((response) => (response.ok ? response.json() : [])),
        fetch(`http://localhost:3000/games/${gameId}`, {
          headers: { Authorization: `Bearer ${token ?? ""}` },
          cache: "no-store",
        }).then((response) => (response.ok ? response.json() : null)),
        fetch(`http://localhost:3000/games/${gameId}/winner-cards`, {
          headers: { Authorization: `Bearer ${token ?? ""}` },
          cache: "no-store",
        }).then((response) => (response.ok ? response.json() : [])),
      ])
        .then(([winners, detail, winnerCards]) => {
          const rows = winners as {
            prizeType?: string;
            cardNumber: number;
            prizeShare?: number | string;
            prizeTotal?: number | string;
            calledNumbers?: number[];
          }[];
          const grids = new Map<number, (number | null)[][]>(
            (winnerCards as { cardNumber: number; grid: (number | null)[][] | string }[]).map((card) => [
              Number(card.cardNumber),
              typeof card.grid === "string" ? JSON.parse(card.grid) : card.grid,
            ]),
          );
          const build = (type: "line" | "bingo") =>
            rows
              .filter((row) => row.prizeType === type)
              .map((row) => ({
                cardNumber: Number(row.cardNumber),
                prize: Number(row.prizeShare ?? row.prizeTotal ?? 0),
                grid: grids.get(Number(row.cardNumber)),
                called: Array.isArray(row.calledNumbers) ? row.calledNumbers : [],
              }));
          const line = build("line");
          const bingo = build("bingo");
          const pages = Math.max(1, Math.ceil(Math.max(line.length, bingo.length) / 2));
          resultShownForRef.current = gameId;
          setResultPage(0);
          setResultPopup({
            gameId,
            gameDate: detail?.bingoAt,
            roomName: detail?.roomName,
            line,
            bingo,
          });
          if (resultHideTimerRef.current) window.clearTimeout(resultHideTimerRef.current);
          if (resultPageTimerRef.current) {
            window.clearInterval(resultPageTimerRef.current);
            resultPageTimerRef.current = null;
          }
          if (pages > 1)
            resultPageTimerRef.current = window.setInterval(() => setResultPage((page) => page + 1), 15000);
          resultHideTimerRef.current = window.setTimeout(
            () => {
              if (resultPageTimerRef.current) {
                window.clearInterval(resultPageTimerRef.current);
                resultPageTimerRef.current = null;
              }
              setResultPopup(null);
            },
            Math.max(2, pages) * 15000,
          );
        })
        .catch(() => undefined);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [resultGameId, params.localId]);
  useEffect(
    () => () => {
      if (resultHideTimerRef.current) window.clearTimeout(resultHideTimerRef.current);
      if (resultPageTimerRef.current) window.clearInterval(resultPageTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    const loadSequenceRef = { current: 0 };
    const load = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (activeGameIdRef.current === null) return;
      if (winnerPopupRef.current) return;
      const sequence = ++loadSequenceRef.current;
      const popupSaved = localStorage.getItem(`bingo-winners-${params.localId}`);
      if (popupSaved) {
        try {
          const popup = JSON.parse(popupSaved) as WinnerPopup;
          const currentGameId =
            localStorage.getItem(`bingo-selected-game-${params.localId}`) ??
            localStorage.getItem(`bingo-draw-game-${params.localId}`);
          if (popup.gameId && currentGameId && popup.gameId !== currentGameId) {
            localStorage.removeItem(`bingo-winners-${params.localId}`);
            setWinnerPopup(null);
            setResultPopup(null);
            setResultGameId(null);
          } else if (popup.type === "bingo") {
            setWinnerPopup(null);
            localStorage.removeItem(`bingo-winners-${params.localId}`);
          } else {
            const alive = popup.expiresAt > Date.now();
            setWinnerPopup(alive ? popup : null);
            if (alive && popup.gameId)
              sessionStorage.setItem(`bingo-line-shown-${params.localId}`, popup.gameId);
            if (!alive) localStorage.removeItem(`bingo-winners-${params.localId}`);
          }
        } catch {
          setWinnerPopup(null);
        }
      } else setWinnerPopup(null);
      const id = localStorage.getItem(`bingo-draw-game-${params.localId}`);
      if (!id) {
        setCalled([]);
        setCurrent(null);
        setGame(null);
        setLineDone(false);
        setDrawStarted(false);
        setWinnerPopup(null);
        localStorage.removeItem(`bingo-draw-${params.localId}`);
        localStorage.removeItem(`bingo-marked-${params.localId}`);
        localStorage.removeItem(`bingo-phase-${params.localId}`);
        return;
      }
      if (finishedGameIdRef.current === id) {
        setCurrent(null);
        setCalled([]);
        setDrawStarted(false);
        setDrawFinished(true);
        return;
      }
      const token = localStorage.getItem("bingo_access_token");
      const loadGame = () =>
        fetch(`http://localhost:3000/games/${id}`, { headers: { Authorization: `Bearer ${token ?? ""}` } })
          .then((response) => (response.ok ? response.json() : null))
          .then((detail) => {
            if (sequence === loadSequenceRef.current && detail) setGame(detail);
          })
          .catch(() => undefined);
      fetch(`http://localhost:3000/games/${id}/draw`, { headers: { Authorization: `Bearer ${token ?? ""}` } })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (sequence !== loadSequenceRef.current) return;
          if (data) {
            if (Boolean(data.finished)) {
              setCalled([]);
              setCurrent(null);
              setDrawStarted(false);
              setDrawFinished(true);
              setResultGameId(
                data?.gameId ??
                  localStorage.getItem(`bingo-selected-game-${params.localId}`) ??
                  localStorage.getItem(`bingo-draw-game-${params.localId}`),
              );
              setLineDone(false);
              localStorage.removeItem(`bingo-draw-${params.localId}`);
              localStorage.removeItem(`bingo-marked-${params.localId}`);
              localStorage.removeItem(`bingo-phase-${params.localId}`);
              setGame(null);
              return;
            }
            if ((data.calledNumbers?.length ?? 0) === 0 && resultShownForRef.current !== null) {
              resultShownForRef.current = null;
              setResultGameId(null);
            }
            const saved = localStorage.getItem(`bingo-draw-${params.localId}`);
            const local = saved ? JSON.parse(saved) : null;
            const apiNumbers = Array.isArray(data.calledNumbers) ? data.calledNumbers : [];
            const localNumbers = Array.isArray(local?.called) ? local.called : [];
            const rawCurrent = data.current ?? null;
            const numbers = Array.isArray(data.calledNumbers) ? apiNumbers : localNumbers;
            setCalled(numbers);
            setCurrent(rawCurrent);
            setDrawStarted(Boolean(data.started) || numbers.length > 0);
            setDrawFinished(false);
            // La línea sale del servidor; antes dependía de la mesa de control.
            setLineDone(
              (data.lineBp != null && data.lineBc != null) ||
                localStorage.getItem(`bingo-phase-${params.localId}`) === "bingo",
            );
            loadGame();
          } else {
            setGame(null);
          }
        })
        .catch(() => {
          const saved = localStorage.getItem(`bingo-draw-${params.localId}`);
          const local = saved ? JSON.parse(saved) : null;
          if (local) {
            setCalled(local.called ?? []);
            setCurrent(local.current ?? null);
            const localActive = Boolean(local.started) || (Array.isArray(local.called) && local.called.length > 0);
            setDrawStarted(localActive);
            setLineDone(localStorage.getItem(`bingo-phase-${params.localId}`) === "bingo");
            if (localActive) loadGame();
            else setGame(null);
          } else {
            setDrawStarted(false);
            setGame(null);
          }
        });
      const drawSaved = localStorage.getItem(`bingo-draw-${params.localId}`);
      if (drawSaved) {
        try {
          const draw = JSON.parse(drawSaved);
          setLineDone(localStorage.getItem(`bingo-phase-${params.localId}`) === "bingo");
          if (draw?.started !== undefined) {
            setDrawStarted(Boolean(draw.started));
          }
        } catch {
          setLineDone(false);
        }
      } else {
        setLineDone(false);
      }
    };
    load();
    const timer = window.setInterval(load, 1000);
    return () => window.clearInterval(timer);
  }, [params.localId]);
  useEffect(() => {
    if (drawStarted || lineDone) return;
    const timer = window.setInterval(() => setPrizeIndex((previous) => (previous + 1) % 2), 5000);
    return () => window.clearInterval(timer);
  }, [drawStarted, lineDone]);
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const localHref =
    params.localId === "virtual"
      ? `/organizations/${params.id}`
      : `/organizations/${params.id}/locals/${params.localId}`;
  const countdownRemaining = game?.bingoAt ? new Date(game.bingoAt).getTime() - nowMs : null;
  const waitingForNextGame = !drawStarted && (!game || (countdownRemaining != null && countdownRemaining >= 0));
  const phase = lineDone && game
      ? "Jugando a Bingo"
      : drawStarted
        ? "Jugando a Línea"
        : waitingForNextGame
          ? "ESPERANDO JUGADA"
        : drawFinished
          ? "BINGO FINALIZADO"
        : !drawStarted && !drawFinished
          ? "ESPERANDO JUGADA"
          : null;
  const nextGameCountdown = countdownRemaining == null
    ? "—"
    : countdownRemaining <= 0
      ? "ahora"
      : `${Math.floor(countdownRemaining / 3600000)}h ${Math.floor((countdownRemaining % 3600000) / 60000)}m ${Math.floor((countdownRemaining % 60000) / 1000)}s`;
  const startCountdown = !drawStarted && !drawFinished && countdownRemaining != null && countdownRemaining >= 0 && countdownRemaining <= 5000
    ? Math.max(1, Math.ceil(countdownRemaining / 1000))
    : null;
  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_12%_0%,rgba(0,217,255,0.10),transparent_28%),radial-gradient(circle_at_88%_4%,rgba(255,215,0,0.06),transparent_24%),linear-gradient(180deg,#061120_0%,#030b19_48%,#02060d_100%)] p-3 text-white sm:p-6 min-[1800px]:p-8">
      <div className="mx-auto max-w-[1500px] min-[1800px]:max-w-[1900px]">
        {winnerPopup && (
          <WinnerCardsPopup
            type={winnerPopup.type}
            page={winnerPage}
            cards={winnerPopup.cards.map((card) => ({ ...card, called: winnerPopup.called }))}
          />
        )}
        {resultPopup && (
          <ResultPopup
            gameDate={resultPopup.gameDate}
            roomName={resultPopup.roomName}
            line={resultPopup.line}
            bingo={resultPopup.bingo}
            page={resultPage}
          />
        )}
        <BingoBoardStage
          bingoAt={game?.bingoAt}
          phase={phase}
          linePrize={game?.linePrize}
          bingoPrize={game?.bingoPrize}
          showBingoPrize={lineDone || (!drawStarted && prizeIndex === 1)}
          called={called}
          current={current}
          roomName={game?.roomName}
          machineActive={Boolean(game)}
          startCountdown={null}
          emptyOverlay={
            game && !drawStarted && !drawFinished && countdownRemaining != null ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-950/25 text-center">
                <div className="flex aspect-[16/9] min-h-[300px] min-w-[480px] flex-col items-center justify-center rounded-2xl border-2 border-[#00D9FF] bg-[radial-gradient(circle_at_50%_0%,rgba(0,217,255,.2),transparent_52%),linear-gradient(180deg,rgba(8,20,37,.97),rgba(2,6,13,.97))] px-10 py-8 shadow-[0_0_30px_rgba(0,217,255,.4),0_0_70px_rgba(0,123,255,.2),inset_0_0_20px_rgba(0,217,255,.1)] sm:min-h-[360px] sm:min-w-[600px] min-[1800px]:min-h-[420px] min-[1800px]:min-w-[720px]">
                  <p className="text-3xl font-black uppercase tracking-[0.35em] text-[#FFD700] [text-shadow:0_0_14px_rgba(255,215,0,.45)] min-[1800px]:text-4xl">Próxima jugada en</p>
                  <p className="mt-1 text-8xl font-black tabular-nums text-[#E50920] [text-shadow:0_0_18px_rgba(229,9,32,.6)] sm:text-9xl">{nextGameCountdown}</p>
                  {game.bingoAt && (
                    <p className="mt-2 text-2xl font-bold text-slate-100 min-[1800px]:text-3xl">
                      {formatDate(game.bingoAt)} - {formatTime(game.bingoAt)}
                    </p>
                  )}
                </div>
              </div>
            ) : null
          }
        />
        <div className="mt-4 flex justify-center">
          <Link href={localHref} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300">
            {params.localId === "virtual" ? "Volver a la organización" : "Volver al local"}
          </Link>
        </div>
      </div>
    </main>
  );
}
