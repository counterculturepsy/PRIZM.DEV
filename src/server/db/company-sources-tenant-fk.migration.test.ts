// @vitest-environment node
/**
 * Migration 0020 (company_sources_workspace_company_fk): fresh initialisation, upgrade from the previous schema with data,
 * the read-only preflight, atomic failure on inconsistent data, and recovery. Only ephemeral in-memory PGlite databases.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";

const MIGRATION_TAG = "0020_company_sources_workspace_company_fk";
const FK = "company_sources_workspace_company_fk";
const scratch = mkdtempSync(join(tmpdir(), "prizm-mig-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The exact read-only query proposed for Production before the migration is ever applied. */
const PREFLIGHT = `select cs.id, cs.workspace_id as source_workspace, c.workspace_id as company_workspace
  from company_sources cs left join companies c on c.id = cs.company_id
  where c.workspace_id is distinct from cs.workspace_id`;

async function database(upTo: "previous" | "current") {
  const client = new PGlite();
  const db = drizzle(client);
  let folder = "drizzle";
  if (upTo === "previous") {
    folder = join(scratch, `previous-${Math.random().toString(36).slice(2)}`);
    cpSync("drizzle", folder, { recursive: true });
    const journalPath = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: Array<{ tag: string }> };
    journal.entries = journal.entries.filter((entry) => entry.tag !== MIGRATION_TAG);
    writeFileSync(journalPath, JSON.stringify(journal));
  }
  await migrate(db, { migrationsFolder: folder });
  return client;
}

async function seedTwoWorkspaces(client: PGlite) {
  const one = async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows[0] as T;
  const a = await one<{ id: string }>(`insert into workspaces (name, slug) values ('Mig A', 'mig-a') returning id`);
  const b = await one<{ id: string }>(`insert into workspaces (name, slug) values ('Mig B', 'mig-b') returning id`);
  const ca = await one<{ id: string }>(`insert into companies (workspace_id, name, dedupe_key) values ($1, 'Mig A Co', 'a') returning id`, [a.id]);
  const cb = await one<{ id: string }>(`insert into companies (workspace_id, name, dedupe_key) values ($1, 'Mig B Co', 'b') returning id`, [b.id]);
  return { a: a.id, b: b.id, ca: ca.id, cb: cb.id };
}

const insertSource = (client: PGlite, workspaceId: string, companyId: string, key: string) =>
  client.query(`insert into company_sources (workspace_id, company_id, provider, source_key, observed_at) values ($1, $2, 'fixture', $3, now())`, [workspaceId, companyId, key]);

async function sqlState(run: () => Promise<unknown>): Promise<string> {
  try { await run(); return "ACCEPTED"; } catch (error) {
    const code = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    return code ?? "UNKNOWN";
  }
}

const statements = () => readFileSync(join("drizzle", `${MIGRATION_TAG}.sql`), "utf8").split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
const hasConstraint = async (client: PGlite) => (await client.query(`select 1 from pg_constraint where conname = $1`, [FK])).rows.length === 1;

describe("migration 0020 on a fresh database", () => {
  it("initialises from scratch, rejects cross-workspace and orphan sources, accepts same-workspace sources", async () => {
    const client = await database("current");
    const ids = await seedTwoWorkspaces(client);
    expect(await hasConstraint(client)).toBe(true);

    await expect(insertSource(client, ids.a, ids.ca, "ok")).resolves.toBeTruthy();
    expect(await sqlState(() => insertSource(client, ids.a, ids.cb, "cross"))).toBe("23503");
    expect(await sqlState(() => insertSource(client, ids.b, ids.ca, "cross-reverse"))).toBe("23503");
    expect(await sqlState(() => insertSource(client, ids.a, "00000000-0000-4000-8000-000000000000", "orphan"))).toBe("23503");
    expect((await client.query(`select count(*)::int as n from company_sources`)).rows[0]).toEqual({ n: 1 });
    expect((await client.query(PREFLIGHT)).rows).toEqual([]);
  });

  it("keeps the intended cascade: deleting a company deletes only its own sources; deleting a workspace deletes the rest", async () => {
    const client = await database("current");
    const ids = await seedTwoWorkspaces(client);
    await insertSource(client, ids.a, ids.ca, "a1");
    await insertSource(client, ids.b, ids.cb, "b1");
    await client.query(`delete from companies where id = $1`, [ids.ca]);
    expect((await client.query(`select workspace_id from company_sources`)).rows).toEqual([{ workspace_id: ids.b }]);
    await client.query(`delete from workspaces where id = $1`, [ids.b]);
    expect((await client.query(`select count(*)::int as n from company_sources`)).rows[0]).toEqual({ n: 0 });
  });
});

describe("migration 0020 upgrading the previous schema", () => {
  it("applies cleanly over consistent data and preserves every row", async () => {
    const client = await database("previous");
    const ids = await seedTwoWorkspaces(client);
    await insertSource(client, ids.a, ids.ca, "a1");
    await insertSource(client, ids.b, ids.cb, "b1");
    expect(await hasConstraint(client), "the previous schema has no composite key").toBe(false);
    expect((await client.query(PREFLIGHT)).rows, "preflight finds nothing to fix").toEqual([]);
    for (const statement of statements()) await client.exec(statement);
    expect(await hasConstraint(client)).toBe(true);
    expect((await client.query(`select count(*)::int as n from company_sources`)).rows[0]).toEqual({ n: 2 });
  });

  it("fails atomically on existing cross-workspace data, rewrites nothing, and recovers once the operator repairs it", async () => {
    const client = await database("previous");
    const ids = await seedTwoWorkspaces(client);
    await insertSource(client, ids.a, ids.cb, "inconsistent"); // possible only on the previous schema
    const before = (await client.query(`select id, workspace_id, company_id from company_sources order by id`)).rows;
    const flagged = (await client.query<{ id: string }>(PREFLIGHT)).rows;
    expect(flagged, "the preflight must list exactly the inconsistent row").toHaveLength(1);

    const failure = await sqlState(async () => { await client.exec(`BEGIN; ${statements().join(";\n")}; COMMIT;`); });
    expect(failure).toBe("23503");
    await client.exec("ROLLBACK").catch(() => undefined);
    expect(await hasConstraint(client), "no half-applied constraint").toBe(false);
    expect((await client.query(`select id, workspace_id, company_id from company_sources order by id`)).rows, "no record was deleted, rewritten or reassigned").toEqual(before);

    // Recovery is a deliberate, reviewed operator action, never automatic: here the stale row is removed by hand.
    await client.query(`delete from company_sources where id = $1`, [flagged[0]?.id]);
    expect((await client.query(PREFLIGHT)).rows).toEqual([]);
    for (const statement of statements()) await client.exec(statement);
    expect(await hasConstraint(client)).toBe(true);
  });

  it("rolls back (drops the constraint) without touching data, and can be re-applied", async () => {
    const client = await database("current");
    const ids = await seedTwoWorkspaces(client);
    await insertSource(client, ids.a, ids.ca, "a1");
    await client.exec(`ALTER TABLE "company_sources" DROP CONSTRAINT "${FK}"`);
    expect((await client.query(`select count(*)::int as n from company_sources`)).rows[0]).toEqual({ n: 1 });
    expect(await sqlState(() => insertSource(client, ids.a, ids.cb, "cross-after-rollback")), "rollback restores the previous, weaker behaviour").toBe("ACCEPTED");
    await client.query(`delete from company_sources where source_key = 'cross-after-rollback'`);
    for (const statement of statements()) await client.exec(statement);
    expect(await hasConstraint(client)).toBe(true);
  });
});
