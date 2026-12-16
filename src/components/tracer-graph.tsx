"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { clip, day, money } from "@/lib/format";
import type { TraceView } from "@/server/tracer/view";

type N = TraceView["nodes"][number];
type E = TraceView["edges"][number];
export const NEW_COINS = "new-coins";
export const nameOf = (n: { id: string; known: { name: string } | null }) => (n.id === NEW_COINS ? "Newly mined coins" : n.known?.name ?? clip(n.id, 8, 6));
const W = 186, H = 48, COL = 290, ROW = 62;
const C = { back: "#6a9c00", forward: "#3987e5", panel: "#0c100e", raised: "#131916", edge: "#34463c", ink: "#e9efeb", mute: "#7f8d85", acid: "#b5f22b", warn: "#f0b429", bad: "#ff6b5e" };

/** Columns by distance, payers to the left. Inside a column, each address sits near the ones it is joined to. The same data always gives the same drawing. */
function layout(nodes: N[], edges: E[]) {
  const columns = new Map<number, N[]>();
  for (const n of nodes) columns.set(n.level, [...(columns.get(n.level) ?? []), n]);
  const at = new Map<string, { x: number; y: number }>();
  const near = new Map<string, string[]>();
  for (const e of edges) { near.set(e.from, [...(near.get(e.from) ?? []), e.to]); near.set(e.to, [...(near.get(e.to) ?? []), e.from]); }
  for (const level of [...columns.keys()].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)) {
    const pull = (n: N) => { const ys = (near.get(n.id) ?? []).flatMap((id) => at.get(id)?.y ?? []); return ys.length ? ys.reduce((s, y) => s + y, 0) / ys.length : 0; };
    const list = columns.get(level)!.map((n) => ({ n, y: pull(n) })).sort((a, b) => a.y - b.y);
    list.forEach(({ n }, i) => at.set(n.id, { x: level * COL, y: (i - (list.length - 1) / 2) * ROW }));
  }
  return at;
}

export function TracerGraph({ view, selected, onSelect, onOpen }: { view: TraceView; selected: string; onSelect: (id: string) => void; onOpen: (id: string) => void }) {
  const at = useMemo(() => layout(view.nodes, view.edges), [view.nodes, view.edges]);
  const box = useMemo(() => {
    const p = [...at.values()], xs = p.map((a) => a.x), ys = p.map((a) => a.y);
    const x = Math.min(...xs) - 30, y = Math.min(...ys) - 50;
    return { x, y, w: Math.max(...xs) + W + 30 - x, h: Math.max(...ys) + H + 40 - y };
  }, [at]);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 560 });
  const [cam, setCam] = useState<{ x: number; y: number; k: number } | null>(null);
  const [over, setOver] = useState<{ e: E; x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  useEffect(() => {
    const el = frame.current!;
    const o = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  // Until the person moves it, the drawing is kept whole in view, but never so small that it cannot be read.
  const fitK = Math.min(1.1, Math.max(0.5, Math.min(size.w / box.w, size.h / box.h)));
  const root = at.get(view.address)!;
  const wide = box.w * fitK > size.w + 1, tall = box.h * fitK > size.h + 1;
  const now = cam ?? { k: fitK, x: wide ? root.x + W / 2 : box.x + box.w / 2, y: tall ? root.y + H / 2 : box.y + box.h / 2 };
  const vw = size.w / now.k, vh = size.h / now.k;
  const zoom = (f: number) => setCam({ ...now, k: Math.min(2.5, Math.max(0.15, now.k * f)) });
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; });
  useEffect(() => {
    const el = frame.current!;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomRef.current(e.deltaY < 0 ? 1.15 : 1 / 1.15); } };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const top = Math.max(1, ...view.edges.map((e) => e.eur));
  const level = new Map(view.nodes.map((n) => [n.id, n.level]));
  const through = (id: string) => view.edges.filter((e) => e.from === id || e.to === id).reduce((s, e) => s + e.eur, 0);

  return (
    <div className="relative">
      <div ref={frame} className="h-[560px] touch-none overflow-hidden rounded-b-[10px] bg-[#080b09]">
        <svg width={size.w} height={size.h} viewBox={`${now.x - vw / 2} ${now.y - vh / 2} ${vw} ${vh}`} role="group" aria-label="Wallets connected to the address. The same information is in the lists below." className="cursor-grab select-none active:cursor-grabbing"
          onPointerDown={(e) => { dragged.current = false; drag.current = { x: e.clientX, y: e.clientY, moved: false }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return;
            if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
            setCam({ ...now, x: now.x - (e.clientX - d.x) / now.k, y: now.y - (e.clientY - d.y) / now.k });
            dragged.current = true;
            drag.current = { x: e.clientX, y: e.clientY, moved: true };
          }}
          onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { if (!drag.current?.moved) drag.current = null; setOver(null); }}>
          <defs>{([["back", C.back], ["forward", C.forward]] as const).map(([k, c]) => <marker key={k} id={`arrow-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0.5 8 4 0 7.5Z" fill={c} /></marker>)}</defs>
          {view.edges.map((e) => {
            const a = at.get(e.from)!, b = at.get(e.to)!;
            // Same column or backwards: the line leaves and arrives by the sides that face each other.
            const right = b.x >= a.x, same = a.x === b.x;
            const x1 = a.x + (right ? W : 0), x2 = b.x + (right && !same ? 0 : W), y1 = a.y + H / 2 + (right ? 0 : 8), y2 = b.y + H / 2 + (right ? 0 : 8);
            const bend = same ? 60 : (x2 - x1) / 2;
            const path = `M${x1} ${y1}C${x1 + bend} ${y1} ${same ? x2 + bend : x2 - bend} ${y2} ${x2} ${y2}`;
            const kind = Math.min(level.get(e.from)!, level.get(e.to)!) < 0 ? "back" : "forward";
            const on = e.from === selected || e.to === selected;
            return (
              <g key={`${e.from}|${e.to}`} onPointerMove={(ev) => { if (drag.current?.moved) return; const r = frame.current!.getBoundingClientRect(); setOver({ e, x: ev.clientX - r.left, y: ev.clientY - r.top }); }} onPointerLeave={() => setOver(null)}>
                <path d={path} fill="none" stroke={C[kind]} strokeWidth={1.2 + 5 * (Math.log10(1 + e.eur) / Math.log10(1 + top))} strokeOpacity={over?.e === e ? 1 : on ? 0.85 : 0.35} strokeDasharray={e.mixed ? "6 5" : undefined} markerEnd={`url(#arrow-${kind})`} />
                <path d={path} fill="none" stroke="transparent" strokeWidth={14} />
              </g>);
          })}
          {view.nodes.map((n) => {
            const p = at.get(n.id)!, special = n.id === NEW_COINS, bad = n.known?.kind === "SANCTIONED";
            const note = bad ? "Sanctions list" : n.state === "READING" ? "Reading…" : n.state === "FAILED" ? "Could not be read" : n.busy ? "Very busy" : n.known && n.known.kind !== "NAMED" ? n.known.kind[0] + n.known.kind.slice(1).toLowerCase() : special ? "No earlier owner" : "";
            const value = money(String(through(n.id)), "EUR", true), hidden = n.hiddenIn + n.hiddenOut, name = nameOf(n);
            return (
              <g key={n.id} transform={`translate(${p.x} ${p.y})`} role="button" tabIndex={0} aria-pressed={n.id === selected} aria-label={`${name}. ${note || (n.opened ? "Opened" : "Not opened")}. ${value} in this drawing`} className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-[#b5f22b] [&:focus-visible>rect]:[stroke-width:3]"
                onClick={() => { if (!dragged.current) onSelect(n.id); }} onDoubleClick={() => { if (!special && !n.opened) onOpen(n.id); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(n.id); } }}>
                <title>{special ? "Newly mined coins" : n.id}</title>
                <rect width={W} height={H} rx={8} fill={n.id === view.address ? "#1a2610" : n.opened ? C.raised : C.panel} stroke={n.id === selected ? C.acid : bad ? C.bad : n.opened ? "#557062" : C.edge} strokeWidth={n.id === selected ? 2 : 1} strokeDasharray={n.opened || special ? undefined : "4 3"} />
                <text x={11} y={19} fontSize={12.5} fill={C.ink} fontWeight={500} fontFamily={n.known || special ? undefined : "var(--font-mono)"}>{bad ? "! " : ""}{name.length > 23 ? `${name.slice(0, 22)}…` : name}</text>
                <text x={11} y={37} fontSize={11.5} fill={C.mute}>{value}{note && <tspan fill={bad ? C.bad : n.state === "FAILED" || n.busy ? C.warn : C.mute}>{` · ${note}`}</tspan>}</text>
                {n.opened && hidden > 0 && <text x={W / 2} y={-5} textAnchor="middle" fontSize={10.5} fill={C.mute}>+{hidden} more in the list</text>}
              </g>);
          })}
        </svg>
      </div>
      <div className="absolute top-3 right-3 flex gap-1.5">
        <button type="button" className="btn px-2.5" aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button><button type="button" className="btn px-2.5" aria-label="Zoom out" onClick={() => zoom(0.8)}>−</button><button type="button" className="btn px-2.5" onClick={() => setCam(null)}>Fit</button>
      </div>
      {over && <div className="pointer-events-none absolute z-10 w-64 rounded-lg border border-edge bg-raised p-3 text-xs" style={{ left: Math.max(0, Math.min(over.x + 14, size.w - 270)), top: Math.min(over.y + 14, size.h - 130) }}>
        <p className="text-sm font-medium">{over.e.priced || over.e.eur ? money(String(over.e.eur)) : "No price"}</p><p className="mt-0.5 break-words text-soft">{over.e.text}</p>
        <p className="mt-1 text-soft">{over.e.count} transfer{over.e.count === 1 ? "" : "s"}, {over.e.first === over.e.last ? day(new Date(over.e.first)) : `${day(new Date(over.e.first))} to ${day(new Date(over.e.last))}`}</p>
        {over.e.shared && <p className="mt-1 text-mute">Estimated share of transactions with several senders.</p>}{over.e.mixed && <p className="mt-1 text-warn">CoinJoin shape: who paid whom cannot be known.</p>}</div>}
    </div>
  );
}
