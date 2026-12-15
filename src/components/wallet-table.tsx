import Link from "next/link";
import { formatUnits } from "@/server/domain/units";
import { big } from "@/server/services/store";
import type { WalletRow } from "@/server/services/wallets";
import { clip, day, int, money } from "@/lib/format";
import { ClassTag, Empty } from "./ui";

type Sort = { current: string; dir: string; href: (key: string) => string };
export function WalletTable({ items, currency, sort }: { items: WalletRow[]; currency: "EUR" | "USD"; sort?: Sort }) {
  if (!items.length) return <Empty>No wallet matches. The index keeps growing: widen the filters or come back later.</Empty>;
  const Th = ({ k, children, num }: { k: string; children: string; num?: boolean }) => {
    const on = sort?.current === k;
    return <th className={num ? "num" : ""} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>{sort ? <Link href={sort.href(k)} scroll={false} className={on ? "text-acid" : "hover:text-ink"}>{children}{on && (sort.dir === "asc" ? " ↑" : " ↓")}</Link> : children}</th>;
  };
  return (
    <table className="tbl">
      <thead><tr><th>Wallet</th><Th k="value" num>Value</Th><th className="num">Native balance</th><Th k="spend">Last spend</Th><Th k="activity">Last movement</Th><th>No spending</th><th>No movement</th><Th k="score" num>Score</Th><Th k="tx" num>Txs</Th><th>Confidence</th></tr></thead>
      <tbody>{items.map((w) => (
        <tr key={w.id.toString()}>
          <td><Link href={`/wallets/${w.id}`} className="font-mono text-[13px] hover:text-acid" title={w.address}>{clip(w.address)}</Link><span className="block text-xs text-mute">{w.network.name}{w.label ? ` · ${w.label}` : ""}{w.kind === "CONTRACT" ? " · contract" : ""}</span></td>
          <td className="num font-medium">{money((currency === "EUR" ? w.valueEur : w.valueUsd)?.toFixed(), currency)}</td>
          <td className="num text-soft">{w.balance ? `${formatUnits(big(w.balance), w.network.decimals, 6)} ${w.network.symbol}` : "–"}</td>
          <td className="whitespace-nowrap">{w.neverSpent ? <span className="text-acid">Never spent</span> : w.lastOutgoingAt ? day(w.lastOutgoingAt) : w.classification === "UNASSESSED" ? "–" : "Unknown"}</td>
          <td className="whitespace-nowrap">{day(w.lastActivityAt)}</td>
          <td><ClassTag value={w.spendClass} /></td><td><ClassTag value={w.classification} /></td>
          <td className="num">{w.score ?? "–"}</td><td className="num">{int(w.txCount)}</td>
          <td className="text-xs text-soft">{w.confidence === "NONE" ? "–" : w.confidence[0] + w.confidence.slice(1).toLowerCase()}</td>
        </tr>))}</tbody>
    </table>
  );
}
