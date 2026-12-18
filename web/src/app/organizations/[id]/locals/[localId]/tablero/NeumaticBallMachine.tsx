"use client";

import { useEffect, useRef, useState } from "react";

type Ball = { n: number; x: number; y: number; vx: number; vy: number };

export default function NeumaticBallMachine({ active, current, resetKey }: { active: boolean; current: number | null; resetKey?: string | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [transferVisible, setTransferVisible] = useState(false);
  const [visibleCurrent, setVisibleCurrent] = useState<number | null>(current);
  const displayNumber = visibleCurrent ?? current;
  const displayInk = displayNumber == null ? "#E50920" : displayNumber <= 20 ? "#183A91" : displayNumber <= 40 ? "#DB3028" : displayNumber <= 60 ? "#26734E" : "#A52C50";

  useEffect(() => {
    if (displayNumber == null) return;
    document.documentElement.style.setProperty("--bingo-display-ink", displayInk);
  }, [displayInk, displayNumber]);

  useEffect(() => {
    setVisibleCurrent(current);
    setTransferVisible(false);
  }, [resetKey]);

  useEffect(() => {
    // Durante el traspaso la API deja `current` en null unos instantes.\
    // Conservamos la última balota visible para evitar un círculo vacío\
    // tanto en el tablero como en OBS; se reemplaza cuando llega la siguiente.
    if (current === null) {
      if (!active) {
        setVisibleCurrent(null);
        setTransferVisible(false);
      }
      return;
    }
    const timer = window.setTimeout(() => setVisibleCurrent(current), 500);
    return () => window.clearTimeout(timer);
  }, [active, current]);

  useEffect(() => {
    setTransferVisible(false);
    if (current === null) return;
    const frame = window.requestAnimationFrame(() => setTransferVisible(true));
    return () => window.cancelAnimationFrame(frame);
  }, [current]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const width = 300;
    const height = 540;
    const cx = width / 2;
    const cy = 260;
    const rx = 134;
    const ry = 238;
    const radius = 9;
    const balls: Ball[] = Array.from({ length: 90 }, (_, index) => {
      const spread = (Math.random() - 0.5) * rx * 1.15;
      const stack = Math.random() * 34;
      return { n: index + 1, x: cx + spread, y: cy + ry - radius - stack, vx: 0, vy: 0 };
    });
    let last = performance.now();
    let air = 0;
    let frame = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.035, (now - last) / 1000);
      last = now;
      air += dt;
      for (let step = 0; step < 3; step += 1) for (const ball of balls) {
        if (!active) continue;
        const nx = (ball.x - cx) / rx;
        const ny = (ball.y - cy) / ry;
        const rising = Math.max(0, ny + 0.15);
        const jet = Math.exp(-((nx - 0.24) ** 2) / 0.06) + Math.exp(-((nx + 0.24) ** 2) / 0.06) + Math.exp(-(nx ** 2) / 0.1);
        const bottomBoost = Math.max(0, ny + 0.2);
        const force = active ? jet * (420 + 340 * rising) + bottomBoost * 520 : 0;
        ball.vx += (Math.sin(air * 5.5 + ball.n * 2.4) * 150 + (cx - ball.x) * 0.42) * dt;
        ball.vy += (380 - force + (active ? Math.cos(air * 8 + ball.n) * 55 : 0)) * dt;
        ball.vx *= Math.exp(-(active ? 0.55 : 1.8) * dt);
        ball.vy *= Math.exp(-(active ? 0.45 : 1.2) * dt);
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        const ox = (ball.x - cx) / (rx - radius);
        const oy = (ball.y - cy) / (ry - radius);
        const distance = Math.hypot(ox, oy);
        if (distance > 1) {
          ball.x = cx + (ball.x - cx) / distance;
          ball.y = cy + (ball.y - cy) / distance;
          const normalX = ox / distance;
          const normalY = oy / distance;
          const impact = ball.vx * normalX + ball.vy * normalY;
          if (impact > 0) { ball.vx -= impact * 1.55 * normalX; ball.vy -= impact * 1.55 * normalY; }
        }
      }
      for (let i = 0; i < balls.length; i += 1) for (let j = i + 1; j < balls.length; j += 1) {
        const a = balls[i]; const b = balls[j]; const dx = b.x - a.x; const dy = b.y - a.y; const distance = Math.hypot(dx, dy) || 0.01;
        if (distance >= radius * 2 + 0.5) continue;
        const nx = dx / distance; const ny = dy / distance; const push = (radius * 2 + 0.5 - distance) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (relative < 0) { const impulse = -relative * (active ? 0.82 : 0.35); a.vx -= impulse * nx; a.vy -= impulse * ny; b.vx += impulse * nx; b.vy += impulse * ny; }
      }
      canvas.width = width; canvas.height = height; context.clearRect(0, 0, width, height);
      const haze = context.createRadialGradient(cx, cy + 150, 4, cx, cy + 50, 245); haze.addColorStop(0, "rgba(31,147,255,.18)"); haze.addColorStop(1, "rgba(21,100,206,0)"); context.fillStyle = haze; context.beginPath(); context.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); context.fill();
      if (active) for (let i = 0; i < 5; i += 1) { const x = cx + (i - 2) * 18 + Math.sin(air * 3 + i) * 6; context.strokeStyle = "rgba(58,177,255,.22)"; context.lineWidth = 2; context.beginPath(); context.moveTo(x, cy + ry - 12); context.quadraticCurveTo(x + Math.sin(air * 4 + i) * 14, cy + 80, x + Math.sin(air * 2 + i) * 24, cy - 120); context.stroke(); }
      for (const ball of balls) {
        const gradient = context.createRadialGradient(ball.x - 3, ball.y - 4, 1, ball.x, ball.y, radius);
        gradient.addColorStop(0, "#ffffff"); gradient.addColorStop(0.48, "#ffffff"); gradient.addColorStop(0.78, "#e7edf4"); gradient.addColorStop(1, "#9aaabd");
        const ink = ball.n <= 20 ? "#183A91" : ball.n <= 40 ? "#DB3028" : ball.n <= 60 ? "#26734E" : "#A52C50";
        context.fillStyle = gradient; context.beginPath(); context.arc(ball.x, ball.y, radius, 0, Math.PI * 2); context.fill();
        context.strokeStyle = "#a7b7c7"; context.lineWidth = 0.8; context.stroke();
        context.strokeStyle = ink; context.lineWidth = 0.9; context.beginPath(); context.arc(ball.x, ball.y, radius * 0.68, 0, Math.PI * 2); context.stroke();
        context.fillStyle = ink; context.font = "bold 7px Arial"; context.textAlign = "center"; context.textBaseline = "middle"; context.fillText(String(ball.n), ball.x, ball.y + 0.5);
        const mini = (x: number, y: number, rotation = 0) => {
          context.save();
          context.translate(x, y);
          context.rotate(rotation);
          context.fillStyle = "rgba(248,251,255,.96)";
          context.beginPath(); context.ellipse(0, 0, radius * 0.34, radius * 0.2, 0, 0, Math.PI * 2); context.fill();
          context.strokeStyle = ink; context.lineWidth = 0.65; context.stroke();
          context.fillStyle = ink; context.font = "bold 3.2px Arial"; context.fillText(String(ball.n), 0, 0.2);
          context.restore();
        };
        mini(ball.x, ball.y - radius * 0.72);
        mini(ball.x, ball.y + radius * 0.72);
        mini(ball.x - radius * 0.72, ball.y, -Math.PI / 2);
        mini(ball.x + radius * 0.72, ball.y, Math.PI / 2);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return <div className="-mt-36 flex flex-col items-center"><div key={`display-${visibleCurrent ?? "idle"}`} className="relative -top-14 flex h-48 w-48 items-center justify-center rounded-full border-4 border-[#FFD700] bg-[radial-gradient(circle_at_35%_25%,#FFFFFF,#E8EEF5_62%,#9DAABF)] text-[6.5rem] font-black leading-none text-[#E50920] shadow-[0_0_30px_rgba(0,217,255,.55),0_0_18px_rgba(255,215,0,.45)] bingo-ball-enter">{visibleCurrent ?? current ?? "--"}</div><div className="relative -top-12 -mb-32 h-40 w-32 overflow-hidden border-t-4 border-b-4 border-amber-300 [clip-path:polygon(35%_0,65%_0,100%_100%,90%_93%,76%_87%,62%_83%,50%_82%,38%_83%,24%_87%,10%_93%,0_100%)] bg-gradient-to-b from-sky-400/80 to-sky-900/80"><span className="pointer-events-none absolute left-[28%] right-[28%] top-0 h-2 rounded-full bg-gradient-to-r from-amber-300 via-yellow-100 to-amber-500" /><span className="pointer-events-none absolute bottom-1 left-[8%] right-[8%] h-2 rounded-full bg-gradient-to-r from-amber-500 via-yellow-100 to-amber-400" />{transferVisible && <span className="neumatic-transfer-ball" />}</div><div style={{ height: 450, minHeight: 450 }} className="relative h-[450px] w-[205px] overflow-hidden rounded-[50%] border-[3px] border-[#00D9FF] bg-[radial-gradient(ellipse_at_50%_48%,rgba(16,45,82,.9),rgba(2,9,24,.98)_72%)] shadow-[inset_0_0_28px_rgba(125,211,252,0.18),0_8px_22px_rgba(0,0,0,0.7)]"><canvas ref={canvasRef} className="absolute inset-0 h-full w-full" /></div><div className="relative z-10 h-7 w-28 rounded-xl border-2 border-[#FFF0A8] bg-[linear-gradient(180deg,#7A5900_0%,#FFD84D_22%,#FFF3AC_48%,#E5B90F_72%,#866000_100%)] shadow-[0_2px_0_#4A3200,0_0_12px_rgba(255,215,0,.65),inset_0_1px_2px_rgba(255,255,255,.8)]"><span className="absolute inset-x-3 top-1 h-[3px] rounded-full bg-white/75 shadow-[0_0_6px_rgba(255,255,255,.9)]" /></div><div className="relative h-16 w-40 [clip-path:polygon(26%_0,74%_0,96%_88%,88%_100%,12%_100%,4%_88%)] border-b-[6px] border-amber-300 bg-gradient-to-r from-slate-950 via-sky-900 to-slate-950 shadow-[0_0_20px_rgba(19,118,255,.55)]"><div className="absolute left-[15%] right-[15%] top-8 h-1 rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(32,183,255,.95)]" /></div><style jsx>{` .neumatic-transfer-ball { position:absolute; left:50%; bottom:-12px; width:18px; height:18px; transform:translateX(-50%); border-radius:50%; background:radial-gradient(circle at 30% 25%,#fff,#e9eef5 65%,#9daabf); border:1px solid #8393a7; animation:neumatic-transfer 500ms cubic-bezier(.35,.05,.3,1) both; } @keyframes neumatic-transfer { 0% { opacity:0; transform:translate(-50%, 18px) scale(.7); } 15% { opacity:1; } 78% { opacity:1; } 100% { opacity:0; transform:translate(-50%, -154px) scale(.92); } } `}</style></div>;
}
