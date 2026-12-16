import { z } from "zod";
import { normalizeAddress } from "@/server/adapters/registry";
import { ApiError, audit, limit, route } from "@/server/api";
import { db } from "@/server/db";
import { runEcdsa } from "@/server/queues";
import { ECDSA_NETWORKS } from "@/server/ecdsa/types";

export const GET = route(async () => {
  const items = await db.ecdsaAnalysis.findMany({
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { network: { select: { key: true, name: true } } },
  });
  return { items };
});

const body = z.object({
  network: z.enum(ECDSA_NETWORKS),
  address: z.string().min(20).max(120),
  title: z.string().max(80).default(""),
});

export const POST = route(async ({ req, user, ip }) => {
  const b = body.parse(await req.json());
  const address = normalizeAddress(b.network, b.address);
  if (!address) throw new ApiError(400, "BAD_ADDRESS", "That is not a valid address on this network.");
  await limit(`ecdsa:${user.id}`, 10, 600);
  const net = await db.blockchainNetwork.findUniqueOrThrow({ where: { key: b.network } });
  const analysis = await db.ecdsaAnalysis.create({
    data: { networkId: net.id, address, title: b.title, createdBy: user.username },
  });
  await runEcdsa(analysis.id);
  await audit(user.id, "ecdsa.create", { network: b.network, address }, ip);
  return { id: analysis.id };
});
