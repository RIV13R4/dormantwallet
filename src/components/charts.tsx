"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, short } from "@/lib/format";

const C = { s1: "#6a9c00", s2: "#3987e5", grid: "#1b2520", text: "#a9b5ae", mute: "#7f8d85", panel: "#0c100e" };
/**
 * The colour belongs to the network, never to its position. This order passes the palette checks for neighbours on the
 * panel colour, but eight hues cannot be told apart in any combination: except for Bitcoin beside Ethereum, use YearMultiples.
 */
export const NETWORK_COLOR: Record<string, string> = { bitcoin: "#6a9c00", ethereum: "#3987e5", litecoin: "#e24d8b", dogecoin: "#d28e05", solana: "#00a888", bnb: "#e76624", polygon: "#9887ef", tron: "#eb6263" };
const axis = { stroke: C.grid, tick: { fill: C.mute, fontSize: 12 }, tickLine: false } as const;
const tip = { contentStyle: { background: "#131916", border: "1px solid #34463c", borderRadius: 8, color: "#e9efeb", fontSize: 13 }, itemStyle: { color: "#e9efeb" }, labelStyle: { color: C.text }, cursor: { fill: "#ffffff0a" } } as const;
const legend = { iconType: "square", iconSize: 10, formatter: (v: unknown) => <span style={{ color: C.text, fontSize: 13 }}>{String(v)}</span> } as const;

export function YearColumns({ data, series, height = 250 }: { data: Record<string, number>[]; series: { key: string; name: string }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="year" {...axis} minTickGap={8} />
        <YAxis {...axis} axisLine={false} tickFormatter={short} allowDecimals={false} width={52} />
        <Tooltip {...tip} formatter={(v) => Number(v).toLocaleString("en-GB")} />
        {series.length > 1 && <Legend {...legend} />}
        {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={NETWORK_COLOR[s.key] ?? (i ? C.s2 : C.s1)} maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** One small chart per network, each with its own scale: a small network would be invisible beside Bitcoin. */
export function YearMultiples({ data, series }: { data: Record<string, number>[]; series: { key: string; name: string }[] }) {
  return (
    <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">{series.map((s) => (
      <figure key={s.key}><figcaption className="mb-1 flex items-center justify-between text-xs text-soft"><span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: NETWORK_COLOR[s.key] ?? C.s1 }} />{s.name}</span><span className="text-mute">{data.reduce((n, d) => n + (d[s.key] ?? 0), 0).toLocaleString("en-GB")} wallets</span></figcaption>
        <YearColumns data={data} series={[s]} height={130} />
      </figure>))}</div>
  );
}

export function ValueArea({ data }: { data: { at: number; value: number; text: string }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.grid} />
        <XAxis dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} {...axis} tickFormatter={(t) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" })} minTickGap={50} />
        <YAxis {...axis} axisLine={false} width={64} tickFormatter={(v) => money(String(v), "EUR", true)} />
        <Tooltip {...tip} labelFormatter={(t) => new Date(Number(t)).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC"} formatter={(v, _n, p) => [`${money(String(v))} (${(p.payload as { text: string }).text})`, "Balance"]} />
        <Area type="stepAfter" dataKey="value" stroke={C.s1} strokeWidth={2} fill={C.s1} fillOpacity={0.1} isAnimationActive={false} dot={{ r: 4, fill: C.s1, stroke: C.panel, strokeWidth: 2 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
