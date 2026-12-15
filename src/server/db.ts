import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { dwPrisma?: PrismaClient };
export const db = (g.dwPrisma ??= new PrismaClient());
