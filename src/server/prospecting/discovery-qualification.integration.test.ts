// @vitest-environment node

import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it, vi } from "vitest";
import type { BusinessSearchRecord, DiscoveryProvider, SourcedValue } from "@/modules/prospecting/providers";
import { createWorkspaceScope } from "@/modules/workspaces/scope";
import { auditLogs, companies, companySources, discoveryRuns, users, workspaceMembers, workspaces } from "@/server/db/schema";

const secret = "test-secret-".padEnd(40, "x");
const generousLimits = { minIntervalSeconds: 0, maxPerHour: 6000, maxPerDay: 30000, inProgressSeconds: 60, providerCooldownSeconds: 0 };
const observedAt = "2026-11-21T21:20:51.000Z";
const sv = (value: string): SourcedValue<string> => ({ value, kind: "observed", confidence: "medium", source: "test", observedAt });
const search = { countryCode: "ZA", city: "Cape Town", industry: "Restaurants & Cafés" };

/** A record shaped like the OSM extract's output. Names, domains and numbers are synthetic. */
function recordFor(i: number): BusinessSearchRecord {
  const n = String(i).padStart(4, "0");
  return {
    externalId: `node/${1000 + i}`,
    name: sv(`Test Biz ${n}`),
    ...(i % 3 === 0 ? { website: sv(`https://biz${n}.example.test`) } : i % 3 === 2 ? { website: sv("not a url") } : {}),
    ...(i % 2 === 0 ? { phone: sv(`+27 21 555 ${n}`) } : {}),
    ...(i % 5 === 0 ? { email: sv(`info${n}@biz${n}.example.test`) } : {}),
    city: sv("Cape Town"),
    industry: sv("Restaurants & Cafés"),
    location: { lat: -33.9 + i / 10_000, lon: 18.4 },
    distanceKm: i / 20,
    categories: [i % 2 === 0 ? "amenity=restaurant" : "amenity=cafe"],
  };
}

/** Pages `total` synthetic records `pageSize` at a time, like the extract's cursor paging. */
function listProvider(total: number, pageSize = 40): DiscoveryProvider {
  return {
    id: "osm_extract",
    displayName: "OpenStreetMap extract (local)",
    license: { name: "ODbL", url: "https://www.openstreetmap.org/copyright", attribution: "© OpenStreetMap contributors" },
    limits: generousLimits,
    capabilities: { countries: ["ZA"], region: false, city: true, industry: true, keyword: true, pagination: "cursor", dataKind: "local_dataset" },
    async coverage(query) {
      return query.city === "Cape Town" ? { supported: true, basis: "Test extract" } : { supported: false, reason: `${query.city} is outside the test extract.` };
    },
    async search(query) {
      const start = query.cursor ? Number(query.cursor) : 0;
      const end = Math.min(total, start + pageSize);
      return {
        records: Array.from({ length: end - start }, (_, index) => recordFor(start + index)),
        ...(end < total ? { cursor: String(end) } : {}),
        provenance: { dataset_id: "11111111-1111-4111-8111-111111111111", dataset_data_timestamp: observedAt },
      };
    },
  };
}

async function setup() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: "drizzle" });
  const [user] = await db.insert(users).values({ email: "owner@example.com" }).returning({ id: users.id });
  const rows = await db.insert(workspaces).values([{ name: "Alpha", slug: "alpha" }, { name: "Beta", slug: "beta" }]).returning({ id: workspaces.id });
  const [alpha, beta] = rows;
  if (!user || !alpha || !beta) throw new Error("Test fixtures were not created");
  await db.insert(workspaceMembers).values([
    { workspaceId: alpha.id, userId: user.id, role: "owner", status: "active" },
    { workspaceId: beta.id, userId: user.id, role: "owner", status: "active" },
  ]);
  vi.resetModules();
  vi.doMock("@/server/db", () => ({ getDatabase: () => db }));
  const discoverySearch = await import("./discovery-search");
  const crm = await import("@/server/crm/service");
  const queries = await import("@/server/prospecting/queries");
  const stored = await import("@/modules/prospecting/company-qualification");
  return {
    db, discoverySearch, crm, queries, stored,
    alpha: createWorkspaceScope({ workspaceId: alpha.id, userId: user.id, role: "owner" }),
    beta: createWorkspaceScope({ workspaceId: beta.id, userId: user.id, role: "owner" }),
    viewer: createWorkspaceScope({ workspaceId: alpha.id, userId: user.id, role: "viewer" }),
  };
}

describe("discovery qualification, filters and pagination", () => {
  it("attaches a deterministic qualification with provenance to every candidate", async () => {
    const { discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(6)], secret };
    const first = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    const second = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    expect(first.totalMatches).toBeNull();
    expect(first.candidates.map((candidate) => candidate.qualification)).toEqual(second.candidates.map((candidate) => candidate.qualification));
    const withWebsite = first.candidates[0];
    expect(withWebsite?.qualification).toMatchObject({ modelVersion: "discovery-q1", website: { status: "present" }, source: { provider: "osm_extract", datasetId: "11111111-1111-4111-8111-111111111111" } });
    expect(first.candidates[1]?.qualification.website.status).toBe("missing");
    expect(first.candidates[2]?.qualification.website.status).toBe("malformed");
    expect(first.candidates[2]?.qualification.invalid).toContain("Website");
    expect(first.candidates[2]?.website).toBeNull();
  });

  it("filters across every source page, reports exact totals and pages without gaps or repeats", async () => {
    const { discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(300)], secret };
    const filters = { website: "missing" };
    const page1 = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, filters);
    expect(page1).toMatchObject({ totalMatches: 100, scanned: 300, scanTruncated: false });
    expect(page1.candidates).toHaveLength(50);
    expect(page1.nextCursor).toBe("o:50");
    const page2 = await discoverySearch.previewCompanyDiscovery(alpha, search, page1.nextCursor ?? undefined, deps, filters);
    expect(page2.totalMatches).toBe(100);
    expect(page2.candidates).toHaveLength(50);
    expect(page2.nextCursor).toBeNull();
    const ids = [...page1.candidates, ...page2.candidates].map((candidate) => candidate.externalId);
    expect(new Set(ids).size).toBe(100);
    expect([...page1.candidates, ...page2.candidates].every((candidate) => candidate.qualification.website.status === "missing")).toBe(true);
  });

  it("sorts by score deterministically across pages and applies the minimum score", async () => {
    const { discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(120)], secret };
    const all = [];
    let cursor: string | undefined;
    do {
      const page = await discoverySearch.previewCompanyDiscovery(alpha, search, cursor, deps, { sort: "score" });
      all.push(...page.candidates);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(all).toHaveLength(120);
    expect(new Set(all.map((candidate) => candidate.externalId)).size).toBe(120);
    const scores = all.map((candidate) => candidate.qualification.totalScore);
    expect(scores).toEqual(scores.toSorted((a, b) => b - a));
    const rerun = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { sort: "score" });
    expect(rerun.candidates.map((candidate) => candidate.externalId)).toEqual(all.slice(0, 50).map((candidate) => candidate.externalId));

    const threshold = scores[10] ?? 0;
    const minimum = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { minScore: String(threshold) });
    expect(minimum.totalMatches).toBe(scores.filter((score) => score >= threshold).length);
    expect(minimum.candidates.every((candidate) => candidate.qualification.totalScore >= threshold)).toBe(true);
  });

  it("filters by contact availability and by category", async () => {
    const { discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(100)], secret };
    const both = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { phone: "on", email: "on" });
    expect(both.totalMatches).toBe(10);
    expect(both.candidates.every((candidate) => candidate.qualification.phone === "valid" && candidate.qualification.email === "valid")).toBe(true);
    const cafes = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { category: "amenity=cafe" });
    expect(cafes.totalMatches).toBe(50);
    expect(cafes.candidates.every((candidate) => candidate.categories.includes("amenity=cafe"))).toBe(true);
  });

  it("rejects bad filters, foreign categories and mismatched page markers before using any quota", async () => {
    const { db, discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(10)], secret };
    const rejects = async (call: Promise<unknown>) => { await expect(call).rejects.toMatchObject({ code: "invalid_query" }); };
    await rejects(discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { website: "maybe" }));
    await rejects(discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { minScore: "101" }));
    await rejects(discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps, { category: "shop=car" }));
    await rejects(discoverySearch.previewCompanyDiscovery(alpha, search, "o:10", deps, {}));
    await rejects(discoverySearch.previewCompanyDiscovery(alpha, search, "10", deps, { sort: "score" }));
    const [runs] = await db.select({ n: count() }).from(discoveryRuns);
    expect(runs?.n).toBe(0);
  });

  it("stops at the scan limit and says the counts may be incomplete", async () => {
    const { discoverySearch, alpha } = await setup();
    const result = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, { providers: [listProvider(7000, 100)], secret }, { website: "missing" });
    expect(result.scanned).toBe(discoverySearch.MAX_SCAN_RECORDS);
    expect(result.scanTruncated).toBe(true);
  }, 60_000);

  it("does not bypass coverage when filters are used", async () => {
    const { discoverySearch, alpha } = await setup();
    await expect(discoverySearch.previewCompanyDiscovery(alpha, { ...search, city: "Johannesburg" }, undefined, { providers: [listProvider(10)], secret }, { website: "missing" }))
      .rejects.toMatchObject({ code: "unsupported_location" });
  });

  it("does not let a viewer search", async () => {
    const { discoverySearch, viewer } = await setup();
    await expect(discoverySearch.previewCompanyDiscovery(viewer, search, undefined, { providers: [listProvider(3)], secret })).rejects.toMatchObject({ code: "invalid_query" });
  });
});

describe("duplicate prevention, workspace isolation and CRM", () => {
  it("never creates a second company from the same source record, even after the company was edited", async () => {
    const { db, discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(3)], secret };
    const preview = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    const [target] = preview.candidates;
    if (!target) throw new Error("No candidate");
    const saved = await discoverySearch.saveDiscoveredCandidate(alpha, target.token, deps);
    expect(saved.created).toBe(true);

    // A user edits the company, which changes the identity the business key was built from.
    await db.update(companies).set({ website: "https://renamed.example.test", domain: "renamed.example.test", dedupeKey: "domain:renamed.example.test", name: "Renamed by user" }).where(eq(companies.id, saved.companyId));

    const again = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    expect(again.candidates[0]).toMatchObject({ existingCompanyId: saved.companyId, existingBasis: "same_source" });
    const resaved = await discoverySearch.saveDiscoveredCandidate(alpha, again.candidates[0]?.token ?? "", deps);
    expect(resaved).toMatchObject({ companyId: saved.companyId, created: false, name: "Renamed by user" });
    const [total] = await db.select({ n: count() }).from(companies);
    expect(total?.n).toBe(1);
    const [company] = await db.select().from(companies).where(eq(companies.id, saved.companyId));
    expect(company?.name).toBe("Renamed by user");
  });

  it("flags a shared phone number as a possible duplicate without merging or blocking", async () => {
    const { db, discoverySearch, alpha } = await setup();
    const deps = { providers: [listProvider(1)], secret };
    await db.insert(companies).values({ workspaceId: alpha.workspaceId, name: "Someone Else Ltd", dedupeKey: "identity:other", phone: "+27 (21) 555-0000", countryCode: "ZA" });
    const preview = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    const candidate = preview.candidates[0];
    expect(candidate?.possibleDuplicates).toHaveLength(1);
    expect(candidate?.possibleDuplicates[0]).toMatchObject({ companyName: "Someone Else Ltd", reason: "same_phone" });
    expect(candidate?.possibleDuplicates[0]?.explanation).toContain("not merged automatically");
    expect(candidate?.existingCompanyId).toBeNull();
    const [before] = await db.select({ n: count() }).from(companies);
    expect(before?.n).toBe(1);
    const saved = await discoverySearch.saveDiscoveredCandidate(alpha, candidate?.token ?? "", deps);
    expect(saved.created).toBe(true);
    const [after] = await db.select({ n: count() }).from(companies);
    expect(after?.n).toBe(2);
  });

  it("keeps companies, duplicate hints and tokens inside their own workspace", async () => {
    const { discoverySearch, alpha, beta } = await setup();
    const deps = { providers: [listProvider(2)], secret };
    const preview = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    const [first] = preview.candidates;
    if (!first) throw new Error("No candidate");
    await discoverySearch.saveDiscoveredCandidate(alpha, first.token, deps);

    const other = await discoverySearch.previewCompanyDiscovery(beta, search, undefined, deps);
    expect(other.candidates.every((candidate) => candidate.existingCompanyId === null && candidate.possibleDuplicates.length === 0)).toBe(true);
    await expect(discoverySearch.saveDiscoveredCandidate(beta, first.token, deps)).rejects.toMatchObject({ code: "invalid_query" });
  });

  it("stores the qualification snapshot at save time and carries it into the CRM lead without changing the company", async () => {
    const { db, discoverySearch, crm, queries, stored, alpha } = await setup();
    const deps = { providers: [listProvider(1)], secret };
    const preview = await discoverySearch.previewCompanyDiscovery(alpha, search, undefined, deps);
    const candidate = preview.candidates[0];
    if (!candidate) throw new Error("No candidate");
    const saved = await discoverySearch.saveDiscoveredCandidate(alpha, candidate.token, deps);

    const [source] = await db.select().from(companySources).where(eq(companySources.companyId, saved.companyId));
    expect(source?.snapshot).toMatchObject({
      qualification_model: "discovery-q1",
      qualification_score: String(candidate.qualification.totalScore),
      qualification_website_status: "present",
      dataset_id: "11111111-1111-4111-8111-111111111111",
    });

    const loaded = await queries.getCompany(alpha, saved.companyId);
    if (!loaded) throw new Error("Company missing");
    const recomputed = stored.qualifyStoredCompany(loaded.company, loaded.sources);
    expect(recomputed.current.totalScore).toBe(candidate.qualification.totalScore);
    expect(recomputed.atDiscovery).toMatchObject({ modelVersion: "discovery-q1", score: candidate.qualification.totalScore });
    expect(recomputed.changedSinceDiscovery).toBe(false);

    const before = await db.select().from(companies).where(eq(companies.id, saved.companyId));
    const lead = await crm.createCrmLead(alpha, { companyId: saved.companyId, title: "Test lead" });
    expect(lead.created).toBe(true);
    const after = await db.select().from(companies).where(eq(companies.id, saved.companyId));
    expect(after).toEqual(before);
    const [audit] = await db.select().from(auditLogs).where(eq(auditLogs.action, "crm.lead_created"));
    expect(audit?.metadata).toMatchObject({ qualificationModel: "discovery-q1", qualificationScore: candidate.qualification.totalScore });

    // A manual CRM edit is reflected by recalculation and never overwritten by it.
    await db.update(companies).set({ email: null }).where(eq(companies.id, saved.companyId));
    const edited = await queries.getCompany(alpha, saved.companyId);
    if (!edited) throw new Error("Company missing");
    const recalculated = stored.qualifyStoredCompany(edited.company, edited.sources);
    expect(recalculated.current.email).toBe("missing");
    expect(recalculated.current.totalScore).toBeLessThan(candidate.qualification.totalScore);
    expect(recalculated.atDiscovery?.score).toBe(candidate.qualification.totalScore);
    expect(recalculated.changedSinceDiscovery).toBe(true);
    const [kept] = await db.select().from(companies).where(eq(companies.id, saved.companyId));
    expect(kept?.email).toBeNull();
  });
});
