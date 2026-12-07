import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };

// DB_QUERY_LOG=1 prints every SQL statement (used to count round trips per request). Off by default.
export const db =
  g.prisma ??
  new PrismaClient({ log: process.env.DB_QUERY_LOG === "1" ? ["query"] : [] });

if (process.env.NODE_ENV !== "production") g.prisma = db;
