import type { Metadata } from "next";
import { EcdsaList } from "@/components/ecdsa";
import { EcdsaStart } from "@/components/ecdsa-start";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "ECDSA Signature Analysis — DormantWallet" };
export const dynamic = "force-dynamic";

export default async function EcdsaPage() {
  const items = await db.ecdsaAnalysis.findMany({
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { network: { select: { key: true, name: true } } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-ink">ECDSA Signature Analysis</h1>
        <p className="mt-1 text-sm text-soft">
          Fetches the public transactions of an address, extracts every ECDSA signature and checks for
          repeated nonces, weak values and anomalies. Supports Bitcoin, Ethereum and Litecoin (all use secp256k1).
        </p>
      </div>

      <EcdsaStart />

      {items.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-mute">Past analyses</h2>
          {/* @ts-expect-error result is Json but we pass it typed */}
          <EcdsaList items={items} />
        </section>
      )}

      <section className="panel px-4 py-4 text-sm text-soft space-y-2">
        <p className="font-medium text-ink">What is checked</p>
        <ul className="list-disc list-inside space-y-1 text-mute">
          <li><strong className="text-soft">Nonce reuse</strong> — same r value in two different transactions (critical: private key derivable)</li>
          <li><strong className="text-soft">Identical signatures</strong> — same (r, s) pair on different transaction hashes</li>
          <li><strong className="text-soft">Weak nonces</strong> — r or s below 2¹²⁸ (suggests biased randomness)</li>
          <li><strong className="text-soft">High-s values</strong> — s &gt; n/2 on Bitcoin/Litecoin (non-normalized, pre-BIP62 or malformed)</li>
          <li><strong className="text-soft">Leading zeros in r</strong> — two or more leading zero bytes (entropy anomaly)</li>
          <li><strong className="text-soft">r = s</strong> — unusual mathematical coincidence</li>
          <li><strong className="text-soft">Intra-transaction nonce reuse</strong> — same r across inputs of one Bitcoin transaction</li>
        </ul>
        <p className="text-xs text-mute pt-1">These are patterns. A finding does not confirm key compromise and is not proof of anything. Verify with the original transaction data.</p>
      </section>
    </div>
  );
}
