"use client";
import { Activity, Bell, Blocks, BookLock, Database, Gauge, Hourglass, KeyRound, Landmark, LogOut, Menu, Radar, ScanLine, Settings, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { send } from "./actions";

const ITEMS = [
  ["/", "Overview", Gauge], ["/radar", "Wallet Radar", Radar], ["/wallets", "Wallet Database", Database], ["/deep-dormant", "Deep Dormant", Hourglass], ["/ancient", "Ancient Wallets", Landmark], ["/explorer", "Blockchain Explorer", Blocks],
  ["/intelligence", "Wallet Intelligence", Activity], ["/vulnerabilities", "Vulnerability Intelligence", ShieldAlert, "Phase 5"], ["/exposure", "Exposure Intelligence", BookLock, "Phase 5"], ["/recovery", "Recovery Lab", KeyRound, "Phase 6"],
  ["/alerts", "Reactivation Alerts", Bell], ["/scans", "Scan Operations", ScanLine], ["/settings", "Settings", Settings],
] as const;

export function Nav({ user, unread, version }: { user: string; unread: number; version: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <aside className="border-line bg-[#080b09] max-lg:border-b lg:sticky lg:top-0 lg:h-screen lg:w-68 lg:shrink-0 lg:border-r">
      <div className="flex items-center justify-between px-5 py-4">
        <Link href="/" className="block leading-tight"><span className="text-[17px] font-semibold tracking-tight text-acid">DORMANTWALLET</span><span className="block text-[11px] text-mute">Blockchain intelligence</span></Link>
        <button type="button" className="btn px-2.5 lg:hidden" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}>{open ? <X size={18} /> : <Menu size={18} />}</button>
      </div>
      <nav className={`${open ? "" : "max-lg:hidden"} flex flex-col px-3 pb-4 lg:h-[calc(100vh-72px)]`}>
        <ul className="space-y-0.5">
          {ITEMS.map(([href, name, Icon, phase]) => {
            const on = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <li key={href}><Link href={href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 ${on ? "bg-[#1a2610] font-medium text-acid" : "text-soft hover:bg-raised hover:text-ink"}`}>
                <Icon size={16} aria-hidden className="shrink-0" /><span className="min-w-0 flex-1 truncate">{name}</span>
                {phase && <span className="text-[11px] text-mute">{phase}</span>}
                {href === "/alerts" && unread > 0 && <span className="rounded bg-acid px-1.5 text-[11px] font-semibold text-[#10160a]">{unread > 99 ? "99+" : unread}</span>}
              </Link></li>
            );
          })}
        </ul>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line px-2.5 pt-3 text-xs text-mute max-lg:mt-3">
          <span className="truncate">{user} · v{version}</span>
          <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={async () => { await send("POST", "/api/auth/logout"); location.href = "/login"; }}><LogOut size={13} aria-hidden />Sign out</button>
        </div>
      </nav>
    </aside>
  );
}
