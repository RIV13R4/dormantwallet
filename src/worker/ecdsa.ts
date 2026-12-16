import { db } from "../server/db";
import { analyzeSignatures } from "../server/ecdsa/analyze";
import { fetchEthSigs, fetchUtxoSigs } from "../server/ecdsa/fetch";
import { log } from "../server/log";
import type { EcdsaJob } from "../server/queues";

const ESPLORA: Record<string, string> = {
  bitcoin: "https://mempool.space/api",
  litecoin: "https://litecoinspace.org/api",
};

export async function ecdsaJob(job: EcdsaJob): Promise<unknown> {
  const { analysisId } = job;

  // Mark as running
  await db.ecdsaAnalysis.update({ where: { id: analysisId }, data: { status: "RUNNING", updatedAt: new Date() } });
  const analysis = await db.ecdsaAnalysis.findUniqueOrThrow({ where: { id: analysisId }, include: { network: true } });
  const { address, network } = analysis;
  const networkKey = network.key;

  log.info({ module: "ecdsa", analysisId, address: address.slice(0, 20), network: networkKey }, "starting ECDSA analysis");

  try {
    let sigs: Awaited<ReturnType<typeof fetchEthSigs>>;

    if (networkKey === "ethereum") {
      sigs = await fetchEthSigs(address);
    } else if (ESPLORA[networkKey]) {
      sigs = await fetchUtxoSigs(address, ESPLORA[networkKey]);
    } else {
      throw new Error(`Network ${networkKey} is not supported for ECDSA analysis.`);
    }

    const result = analyzeSignatures(sigs.sigs, sigs.txCount, sigs.partial, networkKey);

    await db.ecdsaAnalysis.update({
      where: { id: analysisId },
      data: {
        status: "DONE",
        txCount: result.txCount,
        sigCount: result.sigCount,
        result: result as object,
        updatedAt: new Date(),
        error: null,
      },
    });

    log.info({ module: "ecdsa", analysisId, txCount: result.txCount, sigCount: result.sigCount, findings: result.findings.length }, "ECDSA analysis done");
    return { txCount: result.txCount, sigCount: result.sigCount, findings: result.findings.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    log.error({ module: "ecdsa", analysisId, error }, "ECDSA analysis failed");
    await db.ecdsaAnalysis.update({ where: { id: analysisId }, data: { status: "ERROR", error: error.slice(0, 500), updatedAt: new Date() } });
    throw e;
  }
}
