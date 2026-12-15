"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CLASS_NAME, money } from "@/lib/format";

export type GlobePoint = { id: string; year: number; eur: number; cls: string; network: string };
type Placed = GlobePoint & { lon: number; lat: number };
const FIRST = 2009, SPAN = 18;
/** Deterministic spread inside the slice of a year, so points do not pile up. */
const jitter = (id: string, salt: number) => { let h = salt; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };

/** Real wallets on a sphere. Longitude: year of the last spend. Height: value. Click opens the wallet. */
export function Globe({ points }: { points: GlobePoint[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const router = useRouter();
  const [hover, setHover] = useState<{ p: Placed; x: number; y: number } | null>(null);
  const spin = useRef({ angle: 0, drag: null as null | number, moved: 0, paused: false });
  const screen = useRef<{ p: Placed; x: number; y: number }[]>([]);
  const placed = useMemo(() => {
    const logs = points.map((p) => Math.log10(Math.max(1, p.eur)));
    const lo = Math.min(...logs), hi = Math.max(...logs);
    return points.map((p, i): Placed => ({ ...p, lon: ((p.year - FIRST + 0.1 + 0.8 * jitter(p.id, 7)) / SPAN) * 2 * Math.PI, lat: hi > lo ? ((logs[i] - lo) / (hi - lo)) * 2.1 - 1.05 + (jitter(p.id, 31) - 0.5) * 0.2 : jitter(p.id, 31) - 0.5 }));
  }, [points]);

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0, last = performance.now();
    const draw = (t: number) => {
      const s = spin.current;
      if (!still && !s.paused && s.drag === null) s.angle += (t - last) * 0.00009;
      last = t;
      const size = el.clientWidth, dpr = Math.min(2, devicePixelRatio);
      if (el.width !== size * dpr) { el.width = size * dpr; el.height = size * dpr; }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      const R = size * 0.42, cx = size / 2, cy = size / 2, tilt = 0.32;
      const project = (lon: number, lat: number) => {
        const a = lon + s.angle, x = Math.cos(lat) * Math.sin(a), y0 = Math.sin(lat), z0 = Math.cos(lat) * Math.cos(a);
        return { x: cx + R * x, y: cy - R * (y0 * Math.cos(tilt) - z0 * Math.sin(tilt)), z: z0 * Math.cos(tilt) + y0 * Math.sin(tilt) };
      };
      const trace = (at: (k: number) => [number, number]) => {
        for (let k = 0; k < 72; k++) {
          const a = project(...at(k / 72)), b = project(...at((k + 1) / 72));
          g.strokeStyle = a.z > 0 ? "rgba(96,140,112,.42)" : "rgba(60,88,72,.16)";
          g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        }
      };
      g.lineWidth = 1;
      for (let y = 0; y < SPAN; y++) trace((k) => [(y / SPAN) * 2 * Math.PI, (k - 0.5) * Math.PI]);
      for (let l = -2; l <= 2; l++) trace((k) => [k * 2 * Math.PI, (l * Math.PI) / 6]);
      g.strokeStyle = "rgba(181,242,43,.55)"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
      g.font = "11px sans-serif"; g.textAlign = "center";
      for (let y = 0; y < SPAN; y += 2) { const q = project(((y + 0.5) / SPAN) * 2 * Math.PI, -0.02); if (q.z > 0.35) { g.fillStyle = `rgba(169,181,174,${q.z})`; g.fillText(String(FIRST + y), q.x, q.y); } }
      screen.current = [];
      for (const p of placed) {
        const q = project(p.lon, p.lat);
        const front = q.z > 0;
        g.fillStyle = front ? (p.cls === "ANCIENT" ? "#b5f22b" : "#7fa83a") : "rgba(106,156,0,.18)";
        g.beginPath(); g.arc(q.x, q.y, front ? (p.cls === "ANCIENT" ? 2.8 : 2.2) : 1.4, 0, 7); g.fill();
        if (front) screen.current.push({ p, x: q.x, y: q.y });
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [placed]);

  const nearest = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best: (typeof screen.current)[number] | null = null, d = 14 * 14;
    for (const s of screen.current) { const q = (s.x - x) ** 2 + (s.y - y) ** 2; if (q < d) { d = q; best = s; } }
    return best;
  };
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[400px]">
      <canvas ref={canvas} className="size-full touch-pan-y" style={{ cursor: hover ? "pointer" : "grab" }} role="img" aria-label={`${points.length} dormant wallets placed by the year of their last spend and by value. The same wallets are listed in the wallet database.`}
        onPointerDown={(e) => { spin.current.drag = e.clientX; spin.current.moved = 0; }}
        onPointerMove={(e) => {
          const s = spin.current;
          if (s.drag !== null) { s.angle += (e.clientX - s.drag) * 0.008; s.moved += Math.abs(e.clientX - s.drag); s.drag = e.clientX; setHover(null); return; }
          const n = nearest(e); s.paused = !!n; setHover(n);
        }}
        onPointerUp={(e) => { const s = spin.current; s.drag = null; const n = s.moved < 5 ? nearest(e) : null; if (n) router.push(`/wallets/${n.p.id}`); }}
        onPointerLeave={() => { spin.current.drag = null; spin.current.paused = false; setHover(null); }} />
      {hover && <div className="pointer-events-none absolute z-10 rounded-md border border-edge bg-raised px-3 py-2 text-xs whitespace-nowrap" style={{ left: Math.min(hover.x + 12, 230), top: hover.y + 12 }}><b className="block text-sm">{money(String(hover.p.eur))}</b>{CLASS_NAME[hover.p.cls]} · {hover.p.network}<br />Last spend or first receipt: {hover.p.year}</div>}
    </div>
  );
}
