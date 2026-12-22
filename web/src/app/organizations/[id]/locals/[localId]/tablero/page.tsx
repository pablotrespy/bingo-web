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

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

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
  const drawStartedRef = useRef(false);
  const drawFinishedRef = useRef(false);
  const calledRef = useRef<number[]>([]);
  const gameRef = useRef<typeof game>(null);
  drawStartedRef.current = drawStarted;
  drawFinishedRef.current = drawFinished;
  calledRef.current = called;
  gameRef.current = game;
  const [resultPopup, setResultPopup] = useState<ResultPopupData | null>(null);
  const [resultPage, setResultPage] = useState(0);
  const [resultGameId, setResultGameId] = useState<string | null>(null);
  const [winnerPopup, setWinnerPopup] = useState<WinnerPopup | null>(null);
  const [prizeIndex, setPrizeIndex] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // El monitor siempre entra con el audio activo. El usuario puede silenciarlo
  // explícitamente desde el botón del tablero.
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  // Se muestra aviso solo si el navegador bloquea reproducci?n; por defecto el monitor sale con audio activo.
  const [audioBlocked, setAudioBlocked] = useState(false);
  const announcedBallsRef = useRef<Set<string>>(new Set());
  const lastAnnouncedDrawRef = useRef<string | null>(null);
  const lastCountdownAnnouncedRef = useRef<number | null>(null);
  const spanishVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const ballAudioRef = useRef<HTMLAudioElement | null>(null);
  const announcedWinnerRef = useRef<string | null>(null);
  const [winnerPage, setWinnerPage] = useState(0);
  const winnerPopupRef = useRef<WinnerPopup | null>(null);
  winnerPopupRef.current = winnerPopup;
  const winnerExpiresRef = useRef<number | null>(null);
  winnerExpiresRef.current = winnerPopup?.expiresAt ?? null;
  const activeGameIdRef = useRef<string | null>(null);
  const finishedGameIdRef = useRef<string | null>(null);
  const resultShownForRef = useRef<string | null>(null);
  const resultHideTimerRef = useRef<number | null>(null);
  const resultPageTimerRef = useRef<number | null>(null);
  const syncActiveInFlightRef = useRef(false);
  const syncWinnerInFlightRef = useRef(false);
  const loadInFlightRef = useRef(false);
  const linePopupShownRef = useRef<string | null>(null);
  const finishedSeenKey = (localId: string) => `bingo-finished-seen-${localId}`;
  const markFinishedSeen = (localId: string, gameId: string) => {
    try { localStorage.setItem(finishedSeenKey(localId), gameId); } catch {}
  };
  const hasFinishedSeen = (localId: string, gameId: string) => {
    try { return localStorage.getItem(finishedSeenKey(localId)) === gameId; } catch { return false; }
  };
  const liveKey = (localId: string) => `bingo-monitor-live-${localId}`;
  const markLiveGame = (localId: string, gameId: string) => {
    try { sessionStorage.setItem(liveKey(localId), gameId); } catch {}
  };
  const isLiveGame = (localId: string, gameId: string) => {
    try { return sessionStorage.getItem(liveKey(localId)) === gameId; } catch { return false; }
  };
  const clearLiveGame = (localId: string) => {
    try { sessionStorage.removeItem(liveKey(localId)); } catch {}
  };
  const clearLocalGameState = (localId: string) => {
    localStorage.removeItem(`bingo-selected-game-${localId}`);
    localStorage.removeItem(`bingo-draw-game-${localId}`);
    localStorage.removeItem(`bingo-draw-${localId}`);
    localStorage.removeItem(`bingo-marked-${localId}`);
    localStorage.removeItem(`bingo-winners-${localId}`);
    localStorage.removeItem(`bingo-phase-${localId}`);
    localStorage.removeItem(`bingo-result-${localId}`);
    sessionStorage.removeItem(`bingo-line-shown-${localId}`);
    sessionStorage.removeItem(`bingo-popup-closed-bingo-${localId}`);
  };
  const clearMonitorScreen = () => {
    if (resultHideTimerRef.current) { window.clearTimeout(resultHideTimerRef.current); resultHideTimerRef.current = null; }
    if (resultPageTimerRef.current) { window.clearInterval(resultPageTimerRef.current); resultPageTimerRef.current = null; }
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
    activeGameIdRef.current = "";
    finishedGameIdRef.current = null;
    resultShownForRef.current = null;
    lastAnnouncedDrawRef.current = null;
    announcedBallsRef.current.clear();
    lastCountdownAnnouncedRef.current = null;
    linePopupShownRef.current = null;
  };

  // El tablero no selecciona jugada automáticamente: espera a que la mesa de control inicie el sorteo.
  useEffect(() => {
    if (!winnerPopup || !voiceEnabled || !winnerPopup.cards.length) return;
    const cards = winnerPopup.cards.map((card) => Number(card.cardNumber)).filter(Number.isFinite);
    const key = `${winnerPopup.gameId ?? "game"}:${winnerPopup.type}:${cards.join(",")}`;
    if (!cards.length || announcedWinnerRef.current === key) return;
    announcedWinnerRef.current = key;
    // Reutilizar el mismo anuncio generado para OBS, incluyendo los números
    // de los cartones ganadores.
    const token = localStorage.getItem("bingo_access_token") ?? "";
    const url = `${API_URL}/obs/audio/announce?type=${winnerPopup.type}&cards=${encodeURIComponent(cards.join(","))}&token=${encodeURIComponent(token)}`;
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.currentTime = 0;
    void audio.play().then(() => {
      setAudioBlocked(false);
    }).catch(() => {
      setAudioBlocked(true);
      // Fallback de voz solo si el archivo no reproduce.
      const label = winnerPopup.type === "line" ? "L?nea" : "Bingo";
      speak(`${label}. Cart?n ${cards.join(", ")}`);
    });
  }, [winnerPopup, voiceEnabled]);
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
        playMonitorClip("/audio/obs/seguimos.wav");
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
      if (syncActiveInFlightRef.current) return;
      syncActiveInFlightRef.current = true;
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
              // Cambio de jugada activa: limpiar tablero/resultado anterior para no mostrar ganador viejo.
              clearLocalGameState(params.localId);
              clearMonitorScreen();
            }
            // Si esta jugada ya fue finalizada y mostrada en este monitor, no rehidratar resultado anterior al entrar.
            if (hasFinishedSeen(params.localId, data.id)) {
              activeGameIdRef.current = "";
              clearLocalGameState(params.localId);
              clearMonitorScreen();
              return;
            }
            activeGameIdRef.current = data.id;
            localStorage.setItem(`bingo-selected-game-${params.localId}`, data.id);
            localStorage.setItem(`bingo-draw-game-${params.localId}`, data.id);
          } else {
            // No hay jugada activa. Si la anterior termin? y este monitor la sigui? en vivo, dejar que el resultado final se muestre y se limpie solo.
            const currentId = localStorage.getItem(`bingo-draw-game-${params.localId}`);
            const pendingResult = Boolean(resultHideTimerRef.current) || Boolean(resultPageTimerRef.current) || Boolean(winnerPopupRef.current) || Boolean(resultShownForRef.current) || (Boolean(finishedGameIdRef.current) && !hasFinishedSeen(params.localId, finishedGameIdRef.current || ""));
            if (currentId && isLiveGame(params.localId, currentId) && pendingResult) {
              activeGameIdRef.current = "";
              return;
            }
            if (currentId && hasFinishedSeen(params.localId, currentId)) {
              clearLiveGame(params.localId);
              clearLocalGameState(params.localId);
              clearMonitorScreen();
              return;
            }
            const hasVisibleGame = drawStartedRef.current || drawFinishedRef.current || calledRef.current.length > 0 || Boolean(winnerPopupRef.current) || Boolean(resultShownForRef.current) || Boolean(finishedGameIdRef.current);
            if (activeGameIdRef.current && activeGameIdRef.current !== "") {
              activeGameIdRef.current = "";
              // Solo mantener si hay resultado pendiente del mismo juego en vivo.
              if (hasVisibleGame && currentId && isLiveGame(params.localId, currentId) && pendingResult) return;
            }
            if (currentId && finishedGameIdRef.current === currentId) {
              markFinishedSeen(params.localId, currentId);
              clearLiveGame(params.localId);
              clearLocalGameState(params.localId);
              clearMonitorScreen();
              return;
            }
            // Sin jugada activa o con rastro viejo: no conservar tablero/ganador anterior.
            clearLiveGame(params.localId);
            clearLocalGameState(params.localId);
            clearMonitorScreen();
          }
        })
        .catch(() => undefined)
        .finally(() => { syncActiveInFlightRef.current = false; });
    };
    syncActiveDraw();
    const timer = window.setInterval(syncActiveDraw, 2000);
    return () => window.clearInterval(timer);
  }, [params.localId]);
  useEffect(() => {
    const syncServerWinner = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (syncWinnerInFlightRef.current) return;
      const gameId = localStorage.getItem(`bingo-selected-game-${params.localId}`);
      if (!gameId) return;
      const activeGameId = activeGameIdRef.current;
      if (activeGameId && gameId !== activeGameId) return;
      syncWinnerInFlightRef.current = true;
      const token = localStorage.getItem("bingo_access_token");
      fetch(`http://localhost:3000/games/${gameId}/draw`, {
        headers: { Authorization: `Bearer ${token ?? ""}` },
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data) return;
          if (Boolean(data.finished)) {
            // Solo mostrar resultado final si esta jugada fue vista en vivo por este monitor.
            if (hasFinishedSeen(params.localId, gameId) || !isLiveGame(params.localId, gameId) || activeGameIdRef.current !== gameId) {
              markFinishedSeen(params.localId, gameId);
              clearLiveGame(params.localId);
              clearLocalGameState(params.localId);
              clearMonitorScreen();
              return;
            }
            finishedGameIdRef.current = gameId;
            setCurrent(null);
            setDrawStarted(false);
            setDrawFinished(true);
            setResultGameId(gameId);
            if (Array.isArray(data.calledNumbers) && data.calledNumbers.length > 0) setCalled(data.calledNumbers);
            localStorage.removeItem(`bingo-draw-${params.localId}`);
            localStorage.removeItem(`bingo-marked-${params.localId}`);
            localStorage.removeItem(`bingo-phase-${params.localId}`);
          }
          if (Boolean(data.finished) && (data.bingoBp == null || data.bingoBc == null)) {
            markFinishedSeen(params.localId, gameId);
            clearLiveGame(params.localId);
            clearLocalGameState(params.localId);
            clearMonitorScreen();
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
            if (!Boolean(data.finished) && !winnerCards.length && lineCards.length && lineMarked && lineShownGame !== gameId && linePopupShownRef.current !== gameId) {
              linePopupShownRef.current = gameId;
              sessionStorage.setItem(`bingo-line-shown-${params.localId}`, gameId);
              window.setTimeout(() => {
                setWinnerPopup((prev) => prev?.type === "line" && prev.gameId === gameId ? prev : {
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
        .catch(() => undefined)
        .finally(() => { syncWinnerInFlightRef.current = false; });
    };
    syncServerWinner();
    const timer = window.setInterval(syncServerWinner, 2000);
    return () => window.clearInterval(timer);
  }, [params.localId]);
  useEffect(() => {
    if (!resultGameId) return;
    const gameId = resultGameId;
    if (resultShownForRef.current === gameId) return;
    if (hasFinishedSeen(params.localId, gameId)) {
      clearLocalGameState(params.localId);
      clearMonitorScreen();
      return;
    }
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
              markFinishedSeen(params.localId, gameId);
              playMonitorClip("/audio/obs/finalizado.wav");
              clearLiveGame(params.localId);
              clearLocalGameState(params.localId);
              clearMonitorScreen();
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
      if (loadInFlightRef.current) return;
      // No bloquear la lectura del draw por popups; solo evita recargar juego innecesariamente.
      // (Si se bloquea aqu?, al quedar un popup visible se congela la extracci?n y el audio.)
      loadInFlightRef.current = true;
      const sequence = ++loadSequenceRef.current;
      const popupSaved = localStorage.getItem(`bingo-winners-${params.localId}`);
      if (popupSaved) {
        try {
          const popup = JSON.parse(popupSaved) as WinnerPopup;
          const currentGameId =
            localStorage.getItem(`bingo-selected-game-${params.localId}`) ??
            localStorage.getItem(`bingo-draw-game-${params.localId}`);
          // Si la jugada ya fue finalizada/mostrada en este monitor, no restaurar ganador anterior.
          if (popup.gameId && hasFinishedSeen(params.localId, popup.gameId)) {
            clearLocalGameState(params.localId);
            clearMonitorScreen();
            return;
          }
          if (popup.gameId && currentGameId && popup.gameId !== currentGameId) {
            localStorage.removeItem(`bingo-winners-${params.localId}`);
            setWinnerPopup(null);
            setResultPopup(null);
            setResultGameId(null);
          } else if (popup.type === "bingo") {
            // No rehidratar popup/resultado de bingo anterior al entrar; limpiar estado viejo.
            clearLocalGameState(params.localId);
            clearMonitorScreen();
            return;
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
        setDrawStarted(false);
        setDrawFinished(true);
        return;
      }
      // Si esta jugada ya fue finalizada y vista en este monitor, no recargar su resultado al entrar.
      if (hasFinishedSeen(params.localId, id)) {
        clearLocalGameState(params.localId);
        clearMonitorScreen();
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
              const finishedId = data?.gameId ?? localStorage.getItem(`bingo-selected-game-${params.localId}`) ?? localStorage.getItem(`bingo-draw-game-${params.localId}`) ?? id;
              finishedGameIdRef.current = finishedId;
              // Si ya se mostr?/cerr? en este monitor, no volver a mostrar ganador/resultado anterior.
              if (hasFinishedSeen(params.localId, finishedId)) {
                clearLocalGameState(params.localId);
                clearMonitorScreen();
                return;
              }
              setCurrent(null);
              setDrawStarted(false);
              setDrawFinished(true);
              setResultGameId(finishedId);
              // Conservar n?meros en pantalla para evitar parpadeo/reset antes del resumen final.
              if (Array.isArray(data.calledNumbers) && data.calledNumbers.length > 0) setCalled(data.calledNumbers);
              if (data.lineBp != null && data.lineBc != null) setLineDone(true);
              localStorage.removeItem(`bingo-draw-${params.localId}`);
              localStorage.removeItem(`bingo-marked-${params.localId}`);
              localStorage.removeItem(`bingo-phase-${params.localId}`);
              loadGame();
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
            const drawId = localStorage.getItem(`bingo-draw-game-${params.localId}`) ?? id;
            if (lastAnnouncedDrawRef.current !== drawId) {
              lastAnnouncedDrawRef.current = drawId;
              // Al montar/reconectar, marcar las balotas ya cantadas para no recitarlas.
              announcedBallsRef.current = new Set(numbers.map((n:number, idx:number)=>`${drawId}:${n}:${idx+1}`));
              lastCountdownAnnouncedRef.current = null;
            } else {
              // Fuente de audio: n?meros nuevos confirmados en calledNumbers.
              // OBS usa la misma l?gica; no dependemos de current porque puede quedar null/transitorio.
              const previousCount = announcedBallsRef.current.size;
              if (numbers.length < previousCount) {
                // reinicio del bolillero
                announcedBallsRef.current = new Set(numbers.map((n:number, idx:number)=>`${drawId}:${n}:${idx+1}`));
              } else if (numbers.length > previousCount) {
                for (let i = previousCount; i < numbers.length; i += 1) {
                  const n = numbers[i];
                  const ballKey = `${drawId}:${n}:${i + 1}`;
                  if (!announcedBallsRef.current.has(ballKey)) {
                    announcedBallsRef.current.add(ballKey);
                    playBallAudio(Number(n));
                  }
                }
              }
            }
            if (numbers.length > 0 || Boolean(data.started) || rawCurrent != null) {
              markLiveGame(params.localId, drawId);
            }
            setCalled(numbers);
            setCurrent(rawCurrent);
            setDrawStarted(Boolean(data.started) || numbers.length > 0);
            setDrawFinished(false);
            // La línea sale del servidor; antes dependía de la mesa de control.
            setLineDone(data.lineBp != null && data.lineBc != null);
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
            setLineDone(false);
            if (localActive) loadGame();
            else setGame(null);
          } else {
            setDrawStarted(false);
            setGame(null);
          }
        })
        .catch(() => undefined)
        .finally(() => { loadInFlightRef.current = false; });
    };
    load();
    const timer = window.setInterval(load, 1000);
    return () => window.clearInterval(timer);
  }, [params.localId, voiceEnabled]);
  useEffect(() => {
    if (drawStarted || lineDone) return;
    const timer = window.setInterval(() => setPrizeIndex((previous) => (previous + 1) % 2), 5000);
    return () => window.clearInterval(timer);
  }, [drawStarted, lineDone]);
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    localStorage.setItem('bingo-monitor-voice', voiceEnabled ? '1' : '0');
    if (!voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, [voiceEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices();
      spanishVoiceRef.current = voices.find(v => /^es[-_]/i.test(v.lang)) ?? voices.find(v => /spanish/i.test(v.name)) ?? null;
    };
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pick);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Desbloquea audio HTML5 al primer gesto real en el monitor (autoplay policy del navegador).
    const unlock = () => {
      try {
        const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
        if (Ctx) {
          const ctx = new Ctx();
          void ctx.resume().catch(() => undefined);
          window.setTimeout(() => { void ctx.close().catch(() => undefined); }, 250);
        }
      } catch {}
      try {
        const a = new Audio('/audio/obs/n01.wav');
        a.muted = false;
        a.volume = 0.01;
        a.preload = 'auto';
        void a.play().then(() => {
          window.setTimeout(() => { a.pause(); a.currentTime = 0; a.volume = 1; }, 120);
        }).catch(() => undefined);
      } catch {}
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    window.addEventListener('touchstart', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, []);

  const speak = (text: string) => {
    if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-CO';
    u.rate = 0.95;
    u.pitch = 1;
    if (spanishVoiceRef.current) u.voice = spanishVoiceRef.current;
    window.speechSynthesis.speak(u);
  };
  const audioQueueRef = useRef<Array<{ src: string; fallback?: string }>>([]);
  const audioPlayingRef = useRef(false);
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  const pumpMonitorAudio = () => {
    if (audioPlayingRef.current || typeof window === 'undefined') return;
    const next = audioQueueRef.current.shift();
    if (!next) return;
    if (!voiceEnabledRef.current) {
      audioQueueRef.current = [];
      return;
    }
    audioPlayingRef.current = true;
    const audio = new Audio(next.src);
    audio.preload = 'auto';
    const done = () => {
      audioPlayingRef.current = false;
      pumpMonitorAudio();
    };
    audio.onended = done;
    audio.onerror = () => {
      audioPlayingRef.current = false;
      setAudioBlocked(true);
      if (next.fallback) speak(next.fallback);
      pumpMonitorAudio();
    };
    void audio.play().then(() => {
      setAudioBlocked(false);
    }).catch(() => {
      audioPlayingRef.current = false;
      setAudioBlocked(true);
      if (next.fallback) speak(next.fallback);
      // no vaciamos la cola: el siguiente gesto/desbloqueo puede reintentar en futuros eventos;
      // para este clip ya usamos fallback de voz.
      pumpMonitorAudio();
    });
  };

  const enqueueMonitorClip = (src: string, fallback?: string) => {
    if (!voiceEnabledRef.current || typeof window === 'undefined') return;
    audioQueueRef.current.push({ src, fallback });
    pumpMonitorAudio();
  };

  const playBallAudio = (number: number) => {
    const src = `/audio/obs/n${String(number).padStart(2, '0')}.wav`;
    enqueueMonitorClip(src, String(number));
  };
  const playMonitorClip = (src: string) => {
    enqueueMonitorClip(src);
  };
  const audioUnlockedRef = useRef(false);
  const unlockMonitorAudio = (announce = false) => {
    if (typeof window === 'undefined') return;
    // Desbloqueo de audio HTML5 (WAV) por gesto de usuario; sin esto el navegador bloquea play().
    try {
      const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
      if (Ctx) {
        const ctx = new Ctx();
        void ctx.resume().catch(() => undefined);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.00001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.02);
        window.setTimeout(() => { void ctx.close().catch(() => undefined); }, 250);
      }
    } catch {}
    try {
      const a = new Audio('/audio/obs/n01.wav');
      a.volume = 0.01;
      a.preload = 'auto';
      void a.play().then(() => {
        window.setTimeout(() => { a.pause(); a.currentTime = 0; a.volume = 1; }, 120);
        audioUnlockedRef.current = true;
        setAudioBlocked(false);
      }).catch(() => {
        // Si falla incluso en gesto, mantenemos aviso visible.
        setAudioBlocked(true);
      });
    } catch {
      setAudioBlocked(true);
    }
    try {
      if (announce && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance('Audio activado');
        u.lang = 'es-CO';
        u.rate = 0.95;
        if (spanishVoiceRef.current) u.voice = spanishVoiceRef.current;
        window.speechSynthesis.speak(u);
      }
    } catch {}
  };
  const toggleVoice = () => {
    if (voiceEnabled) {
      setVoiceEnabled(false);
      setAudioBlocked(false);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      return;
    }
    setVoiceEnabled(true);
    setAudioBlocked(false);
    unlockMonitorAudio(true);
  };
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
  const nextGameCountdown = (() => {
    if (countdownRemaining == null) return "--";
    if (countdownRemaining <= 0) return "ahora";
    const total = Math.floor(countdownRemaining / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  })();
  const startCountdown = !drawStarted && !drawFinished && countdownRemaining != null && countdownRemaining >= 0 && countdownRemaining <= 5000
    ? Math.max(1, Math.ceil(countdownRemaining / 1000))
    : null;
  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_12%_0%,rgba(0,217,255,0.10),transparent_28%),radial-gradient(circle_at_88%_4%,rgba(255,215,0,0.06),transparent_24%),linear-gradient(180deg,#061120_0%,#030b19_48%,#02060d_100%)] p-3 text-white sm:p-6 min-[1800px]:p-8">
      <div className="mx-auto max-w-[1500px] min-[1800px]:max-w-[1900px]">
        {audioBlocked && voiceEnabled && (
          <button
            type="button"
            onClick={() => { unlockMonitorAudio(); setAudioBlocked(false); }}
            className="fixed bottom-5 left-5 z-[80] rounded-xl border border-amber-300/60 bg-slate-950/95 px-4 py-3 text-sm font-semibold text-amber-200 shadow-[0_0_24px_rgba(251,191,36,.18)]"
          >
            Activar audio del monitor
          </button>
        )}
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
          voiceEnabled={voiceEnabled}
          onToggleVoice={toggleVoice}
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
