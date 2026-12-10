// @vitest-environment node
/**
 * ROUTE-HANDLER tests (not service tests, not browser E2E): the real exported GET handlers of the capability-kit API and the
 * public share route are called with real Request objects. They run the real session-scoped getWorkspaceContext (membership,
 * capability, workspace cookie), the real rate limiter and the real services against a migrated in-memory PGlite database.
 * Replaced: the session provider, cookies(), redirect/notFound and the Vercel client-address environment. Not covered here:
 * Next.js routing/middleware and a real browser (see the Playwright suite).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildTenants, type Tenants } from "@/server/testing/tenant-fixture";

const ACTIVE_WORKSPACE_COOKIE = "prizm_active_workspace";
let t: Tenants;
let actingUserId: string | null = null;
let cookieValue: string | undefined;

class Redirected extends Error { constructor(readonly to: string) { super(`redirect:${to}`); } }
class NotFound extends Error {}

const observe = (boundary: string, data: Record<string, unknown>) => console.log(`EVIDENCE ${JSON.stringify({ boundary, ...data })}`);
const uuid = () => crypto.randomUUID();

type Called =
  | { kind: "response"; status: number; body: string; bytes: number; headers: Record<string, string> }
  | { kind: "redirect"; to: string } | { kind: "notFound" } | { kind: "unauthenticated" } | { kind: "error"; name: string };

async function call(run: () => Promise<Response>, user: string | null = null, cookie?: string): Promise<Called> {
  actingUserId = user;
  cookieValue = cookie;
  try {
    const response = await run();
    const buffer = Buffer.from(await response.arrayBuffer());
    const isText = (response.headers.get("content-type") ?? "").startsWith("text/");
    return {
      kind: "response", status: response.status, body: isText ? buffer.toString() : "", bytes: buffer.length,
      headers: Object.fromEntries(["cache-control", "x-content-type-options", "x-robots-tag", "content-type"].map((name) => [name, response.headers.get(name) ?? ""])),
    };
  } catch (error) {
    if (error instanceof Redirected) return { kind: "redirect", to: error.to };
    if (error instanceof NotFound) return { kind: "notFound" };
    if (error instanceof Error && error.message === "UNAUTHENTICATED") return { kind: "unauthenticated" };
    return { kind: "error", name: error instanceof Error ? error.name : "unknown" };
  }
}

const get = (url: string) => new Request(`http://127.0.0.1:3100${url}`);

beforeAll(async () => {
  vi.resetModules();
  vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3100");
  vi.stubEnv("AUTH_SECRET", "isolation-suite-fictional-secret-0123456789");
  // Never dialled: "@/server/db" is replaced by the in-memory PGlite instance. Present only so env validation passes.
  vi.stubEnv("DATABASE_URL", "postgres://fictional:fictional@127.0.0.1:1/never_connected");
  vi.stubEnv("AUDIT_USER_AGENT", "PrizmIsolationSuite/0.0 (+https://example.test)");
  vi.doMock("@/server/auth/session", () => ({
    requireSession: async () => { if (!actingUserId) throw new Error("UNAUTHENTICATED"); return { user: { id: actingUserId } }; },
  }));
  vi.doMock("next/headers", () => ({
    cookies: async () => ({ get: (name: string) => (name === ACTIVE_WORKSPACE_COOKIE && cookieValue ? { name, value: cookieValue } : undefined), set: vi.fn(), delete: vi.fn() }),
    headers: async () => new Headers(),
  }));
  vi.doMock("next/navigation", () => ({
    redirect: (to: string) => { throw new Redirected(to); },
    notFound: () => { throw new NotFound(); },
  }));
  vi.doMock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
  t = await buildTenants();
}, 180_000);

afterAll(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("GET /s/[token] (public share link route handler)", () => {
  const share = async (token: string, headers?: Record<string, string>) => {
    const { GET } = await import("@/app/s/[token]/route");
    return call(() => GET(new Request(`http://127.0.0.1:3100/s/${encodeURIComponent(token)}`, headers ? { headers } : {}), { params: Promise.resolve({ token }) }));
  };

  it("serves exactly the PDF of the link's own pack, privately, and never the other tenant's", async () => {
    const own = await share(t.a.shareToken);
    const theirs = await share(t.b.shareToken);
    expect(own).toMatchObject({ kind: "response", status: 200 });
    expect(theirs).toMatchObject({ kind: "response", status: 200 });
    if (own.kind === "response" && theirs.kind === "response") {
      expect(own.headers["content-type"]).toBe("application/pdf");
      expect(own.headers["cache-control"]).toBe("private, no-store");
      expect(own.headers["x-robots-tag"]).toContain("noindex");
      expect(own.headers["x-content-type-options"]).toBe("nosniff");
      expect([own.bytes, theirs.bytes].every((n) => n > 100)).toBe(true);
    }
  });

  it("answers every invalid token identically (404, same body and headers): unknown, malformed, tampered, other-type and substituted identifiers", async () => {
    const candidates = [
      uuid(), "short", "", `${t.a.shareToken}x`, t.a.shareToken.slice(1), t.a.shareToken.toUpperCase(),
      `${t.a.shareToken.slice(0, -1)}${t.a.shareToken.endsWith("A") ? "B" : "A"}`,
      t.a.packId, t.b.packId, t.a.shareLinkId, t.b.shareLinkId, "../" + t.b.shareToken, "%2e%2e%2f", "a".repeat(5000),
    ];
    const results: Called[] = [];
    for (const token of candidates) results.push(await share(token));
    for (const result of results) expect(result).toMatchObject({ kind: "response", status: 404, body: "This item is unavailable." });
    expect(new Set(results.map((r) => JSON.stringify(r))).size, "all refusals are indistinguishable").toBe(1);
    observe("route./s/[token].invalid", { variants: candidates.length, distinctResponses: 1 });
  });

  it("stops revoked, expired and exhausted links with the same 404, and a revocation by the other tenant changes nothing", async () => {
    const { packs } = t.services;
    const { kitShareLinks } = await import("@/server/db/schema");
    const { eq } = await import("drizzle-orm");
    const revoked = await packs.createKitShareLink(t.scopes.alice, { packId: t.a.packId });
    const expired = await packs.createKitShareLink(t.scopes.alice, { packId: t.a.packId });
    const single = await packs.createKitShareLink(t.scopes.alice, { packId: t.a.packId, maxDownloads: 1 });
    expect(await share(revoked.token)).toMatchObject({ status: 200 });
    await packs.revokeKitShareLink(t.scopes.alice, revoked.linkId);
    await t.db.update(kitShareLinks).set({ createdAt: new Date(Date.now() - 2 * 86_400_000), expiresAt: new Date(Date.now() - 86_400_000) }).where(eq(kitShareLinks.id, expired.linkId));
    expect(await share(single.token)).toMatchObject({ status: 200 });
    const outcomes = [await share(revoked.token), await share(expired.token), await share(single.token)];
    for (const outcome of outcomes) expect(outcome).toMatchObject({ kind: "response", status: 404, body: "This item is unavailable." });
    // Bob revoking Alice's link id is a no-op: her link keeps working.
    await packs.revokeKitShareLink(t.scopes.bob, t.a.shareLinkId);
    expect(await share(t.a.shareToken)).toMatchObject({ status: 200 });
  });

  it("denied requests leave the other workspace untouched", async () => {
    const beforeB = await t.snapshot(t.b.workspaceId);
    for (const token of [uuid(), t.a.packId, `${t.a.shareToken}x`]) await share(token);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(beforeB);
  });

  it("rate limits repeated requests from one client address (429) without affecting another address", async () => {
    vi.stubEnv("VERCEL", "1");
    try {
      const statuses = new Set<number>();
      let first429: Called | undefined;
      for (let attempt = 0; attempt < 150 && !first429; attempt++) {
        const result = await share(uuid(), { "x-vercel-forwarded-for": "203.0.113.77" });
        if (result.kind === "response") { statuses.add(result.status); if (result.status === 429) first429 = result; }
      }
      expect(first429, "the limiter must engage within 150 requests").toBeDefined();
      expect([...statuses].sort()).toEqual([404, 429]);
      expect(await share(t.a.shareToken, { "x-vercel-forwarded-for": "203.0.113.78" })).toMatchObject({ status: 200 });
      observe("route./s/[token].rate-limit", { statusesSeen: [...statuses].sort() });
    } finally {
      vi.stubEnv("VERCEL", "");
    }
  });
});

describe("GET /api/kits/assets/[assetId] and /api/kits/packs/[packId]/pdf (session-scoped route handlers)", () => {
  const asset = async (id: string, user: string | null, cookie?: string, query = "") => {
    const { GET } = await import("@/app/api/kits/assets/[assetId]/route");
    return call(() => GET(get(`/api/kits/assets/${id}${query}`), { params: Promise.resolve({ assetId: id }) }), user, cookie);
  };
  const pack = async (id: string, user: string | null, cookie?: string) => {
    const { GET } = await import("@/app/api/kits/packs/[packId]/pdf/route");
    return call(() => GET(get(`/api/kits/packs/${id}/pdf`), { params: Promise.resolve({ packId: id }) }), user, cookie);
  };

  it("serves own documents and packs to members of every role, including viewers (read capability)", async () => {
    for (const user of [t.users.alice.id, t.users.viewerA.id]) {
      expect(await asset(t.a.assetId, user)).toMatchObject({ kind: "response", status: 200 });
      expect(await pack(t.a.packId, user)).toMatchObject({ kind: "response", status: 200 });
    }
  });

  it("answers a foreign id exactly like a missing id, for every identity, and a forged workspace cookie does not change that", async () => {
    const identities: Array<[string, string, string | undefined]> = [["alice", t.users.alice.id, undefined], ["alice with forged B cookie", t.users.alice.id, t.b.workspaceId], ["viewer", t.users.viewerA.id, undefined]];
    for (const [label, user, cookie] of identities) {
      const foreignAsset = await asset(t.b.assetId, user, cookie);
      expect(foreignAsset, `${label}: asset`).toEqual(await asset(uuid(), user, cookie));
      expect(foreignAsset).toMatchObject({ kind: "response", status: 404, body: "This item is unavailable." });
      const foreignPack = await pack(t.b.packId, user, cookie);
      expect(foreignPack, `${label}: pack`).toEqual(await pack(uuid(), user, cookie));
      expect(foreignPack).toMatchObject({ status: 404 });
    }
  });

  it("rejects malformed identifiers and versions before any lookup", async () => {
    for (const id of ["not-a-uuid", "../x", "1"]) expect(await asset(id, t.users.alice.id)).toMatchObject({ status: 404 });
    for (const query of ["?version=0", "?version=abc", "?version=1.5", "?version=1001", "?version=-1"]) expect(await asset(t.a.assetId, t.users.alice.id, undefined, query), query).toMatchObject({ status: 404 });
    expect(await asset(t.a.assetId, t.users.alice.id, undefined, "?version=1")).toMatchObject({ status: 200 });
  });

  it("authentication failures never reach the service: unauthenticated, suspended, no membership and platform admin get no bytes", async () => {
    const beforeA = await t.snapshot(t.a.workspaceId);
    const callers: Array<[string, string | null]> = [["unauthenticated", null], ["suspended", t.users.suspendedA.id], ["no membership", t.users.outsider.id], ["platform admin", t.users.platformAdmin.id]];
    const kinds: Record<string, string> = {};
    for (const [label, user] of callers) {
      for (const result of [await asset(t.a.assetId, user, t.a.workspaceId), await pack(t.a.packId, user, t.a.workspaceId)]) {
        kinds[label] = result.kind;
        expect(result.kind === "response" ? result.bytes : 0, `${label} must receive no document`).toBe(0);
        expect(["unauthenticated", "redirect", "notFound"]).toContain(result.kind);
      }
    }
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
    observe("route.kits.auth-failures", kinds);
  });
});
