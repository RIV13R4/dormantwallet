import Link from "next/link";
import type { ReactNode } from "react";
import { CLASS_NAME } from "@/lib/format";

export function Panel({ title, aside, children, className = "", flush }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`panel min-w-0 ${className}`}>
      {title && <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3.5 pb-2"><h2 className="text-[15px] font-semibold">{title}</h2>{aside && <div className="text-xs text-mute">{aside}</div>}</header>}
      <div className={flush ? "relative overflow-x-auto" : `px-4 pb-4 ${title ? "pt-1" : "pt-4"}`}>{children}</div>
    </section>
  );
}

export function PageHead({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-3xl"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{text && <p className="mt-1 text-soft">{text}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

const TONE: Record<string, string> = {
  UNASSESSED: "border-line text-mute", ACTIVE: "border-edge text-soft", DORMANT: "border-[#33521f] bg-[#131d0c] text-[#b9d795]", LONG_DORMANT: "border-[#466d1c] bg-[#182709] text-[#c3e88b]",
  DEEP_DORMANT: "border-[#6a9c00] bg-[#213509] text-[#d0f58a]", ANCIENT: "border-acid bg-acid text-[#10160a] font-semibold",
};
export const ClassTag = ({ value }: { value: string }) => <span className={`inline-block rounded-[5px] border px-2 py-px text-xs whitespace-nowrap ${TONE[value]}`}>{CLASS_NAME[value]}</span>;

const STATE: Record<string, [string, string, string]> = {
  OK: ["✓", "text-acid", "Working"], RUNNING: ["▸", "text-acid", "Running"], COMPLETED: ["✓", "text-acid", "Completed"], PAUSED: ["!", "text-warn", "Paused"], QUOTA: ["!", "text-warn", "Daily quota used"],
  FAILED: ["×", "text-bad", "Failed"], CANCELLED: ["–", "text-mute", "Cancelled"], OFF: ["–", "text-mute", "Off"], UNUSED: ["–", "text-mute", "Not used yet"],
};
export function State({ value, text }: { value: string; text?: string }) {
  const [mark, color, name] = STATE[value] ?? ["–", "text-mute", value];
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className={`inline-grid size-4 place-items-center rounded-full border border-current text-[10px] leading-none font-bold ${color}`}>{mark}</span>{text ?? name}</span>;
}

export const ALERT_NAME: Record<string, string> = { REACTIVATED: "Reactivated", OUTGOING: "Spent", INCOMING: "Received", BALANCE_CHANGE: "Balance changed", TOKEN_MOVEMENT: "Tokens changed" };

/** One link per choice, so every view has its own address. */
export const Picks = ({ label, value, options, href }: { label: string; value?: string; options: { key?: string; name: string }[]; href: (key?: string) => string }) => (
  <nav aria-label={label} className="flex flex-wrap gap-1.5">{options.map((o) => <Link key={o.key ?? "all"} href={href(o.key)} scroll={false} aria-current={o.key === value ? "true" : undefined} className={`rounded-md border px-2.5 py-1 text-xs ${o.key === value ? "border-[#6a9c00] bg-[#1a2610] text-acid" : "border-line text-soft hover:border-edge hover:text-ink"}`}>{o.name}</Link>)}</nav>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-8 text-center text-mute">{children}</p>;
export const Meter = ({ value, label }: { value: number; label: string }) => (
  <div role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-[#1c2a0c]"><div className="h-full rounded-full bg-s1" style={{ width: `${Math.max(value > 0 ? 1 : 0, Math.min(100, value))}%` }} /></div>
);
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs text-mute">{label}</dt><dd className="mt-0.5 break-words">{children}</dd></div>;
