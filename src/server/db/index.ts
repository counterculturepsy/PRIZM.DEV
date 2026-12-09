import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getServerEnv, resolveRuntimeDatabaseUrl } from "@/config/env";
import * as schema from "./schema";

const globalDatabase = globalThis as unknown as { prizmPool?: Pool };

export function getDatabase() {
  const env = getServerEnv();
  const pool = globalDatabase.prizmPool ?? new Pool({ connectionString: resolveRuntimeDatabaseUrl(env), max: 10 });
  globalDatabase.prizmPool = pool;
  return drizzle(pool, { schema });
}

export type Database = ReturnType<typeof getDatabase>;

export async function closeDatabase(): Promise<void> {
  if (!globalDatabase.prizmPool) return;
  await globalDatabase.prizmPool.end();
  delete globalDatabase.prizmPool;
}
