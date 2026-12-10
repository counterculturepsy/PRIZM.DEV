// @vitest-environment node
/**
 * Request-boundary tenant isolation. Unlike the service-layer suite, nothing between the "request" and the database is
 * replaced except the four framework edges (session, cookies, redirect/notFound, revalidate): the real server actions run
 * the real getWorkspaceContext against a real, migrated PGlite database. Every denial is judged by a fingerprint of the
 * victim workspace, not by the response.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildTenants, type Tenants } from "@/server/testing/tenant-fixture";

const ACTIVE_WORKSPACE_COOKIE = "prizm_active_workspace";
let t: Tenants;
let actingUserId: string | null = null;
let cookieValue: string | undefined;
const cookieWrites: string[] = [];

class Redirected extends Error { constructor(readonly to: string) { super(`redirect:${to}`); } }
class NotFound extends Error { constructor() { super("notFound"); } }

type Outcome = { kind: "returned"; value: unknown } | { kind: "redirect"; to: string } | { kind: "notFound" } | { kind: "unauthenticated" } | { kind: "error"; name: string };

function observe(boundary: string, data: Record<string, unknown>) {
  console.log(`EVIDENCE ${JSON.stringify({ boundary, ...data })}`);
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const idle = { status: "idle" } as never;

async function act(userId: string | null, cookie: string | undefined, call: () => Promise<unknown>): Promise<Outcome> {
  actingUserId = userId;
  cookieValue = cookie;
  try {
    return { kind: "returned", value: await call() };
  } catch (error) {
    if (error instanceof Redirected) return { kind: "redirect", to: error.to };
    if (error instanceof NotFound) return { kind: "notFound" };
    if (error instanceof Error && error.message === "UNAUTHENTICATED") return { kind: "unauthenticated" };
    return { kind: "error", name: error instanceof Error ? error.name : "unknown" };
  }
}

beforeAll(async () => {
  vi.resetModules();
  vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3100");
  vi.stubEnv("AUTH_SECRET", "isolation-suite-fictional-secret-0123456789");
  // Never dialled: "@/server/db" is replaced by the in-memory PGlite instance. Present only so env validation passes.
  vi.stubEnv("DATABASE_URL", "postgres://fictional:fictional@127.0.0.1:1/never_connected");
  vi.stubEnv("AUDIT_USER_AGENT", "PrizmIsolationSuite/0.0 (+https://example.test)");
  vi.doMock("@/server/auth/session", () => ({
    requireSession: async () => {
      if (!actingUserId) throw new Error("UNAUTHENTICATED");
      return { user: { id: actingUserId } };
    },
  }));
  vi.doMock("next/headers", () => ({
    cookies: async () => ({
      get: (name: string) => (name === ACTIVE_WORKSPACE_COOKIE && cookieValue ? { name, value: cookieValue } : undefined),
      set: (name: string, value: string) => { cookieWrites.push(`${name}=${value}`); },
      delete: vi.fn(),
    }),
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

describe("server actions run the real membership and capability check", () => {
  it("a viewer is refused every CRM write at the request boundary and workspace A is unchanged", async () => {
    const actions = await import("@/app/app/crm/actions");
    const before = await t.snapshot(t.a.workspaceId);
    const attempts: Array<[string, () => Promise<unknown>]> = [
      ["createCrmLeadAction", () => actions.createCrmLeadAction(idle, form({ companyId: t.a.companyId, title: "Viewer lead" }))],
      ["addCrmNoteAction", () => actions.addCrmNoteAction(idle, form({ leadId: t.a.leadId, body: "Viewer note" }))],
      ["changeDealStageAction", () => actions.changeDealStageAction(idle, form({ leadId: t.a.leadId, stage: "discovery" }))],
      ["addCrmTaskAction", () => actions.addCrmTaskAction(idle, form({ leadId: t.a.leadId, title: "Viewer task" }))],
    ];
    const results: Record<string, string> = {};
    for (const [label, call] of attempts) {
      const outcome = await act(t.users.viewerA.id, undefined, call);
      results[label] = outcome.kind;
      expect(outcome.kind, `${label}: a viewer must hit notFound`).toBe("notFound");
    }
    observe("http.viewer-crm-writes", { results, stateUnchanged: true });
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
  });

  it("inviting is refused for a viewer and the owner role cannot be granted through the action", async () => {
    const { inviteMemberAction } = await import("@/app/app/actions");
    const { workspaceInvitations } = await import("@/server/db/schema");
    const before = (await t.db.select().from(workspaceInvitations)).length;
    const viewer = await act(t.users.viewerA.id, undefined, () => inviteMemberAction(idle, form({ email: "v-invite@example.test", role: "viewer" })));
    expect(viewer.kind).toBe("notFound");
    const ownerGrant = await act(t.users.alice.id, undefined, () => inviteMemberAction(idle, form({ email: "mint-owner@example.test", role: "owner" })));
    expect(ownerGrant.kind === "returned" && (ownerGrant.value as { status?: string }).status, "owner invitations must be rejected by validation").toBe("error");
    expect((await t.db.select().from(workspaceInvitations)).length, "no invitation row may be created by a rejected request").toBe(before);
    observe("http.invite-guards", { viewer: viewer.kind, ownerGrant: ownerGrant.kind === "returned" ? "validation-error" : ownerGrant.kind });
  });

  it("a forged active-workspace cookie naming Bob's workspace cannot move Alice into it", async () => {
    const { createCrmLeadAction } = await import("@/app/app/crm/actions");
    const { leads } = await import("@/server/db/schema");
    const { eq } = await import("drizzle-orm");
    const before = await t.snapshot(t.b.workspaceId);
    const outcome = await act(t.users.alice.id, t.b.workspaceId, () => createCrmLeadAction(idle, form({ companyId: t.a.companyId, title: "Forged cookie lead" })));
    expect(await t.snapshot(t.b.workspaceId), "workspace B must be untouched").toEqual(before);
    // Positive control: the request must have really created a lead (a redirect to its page), and only in workspace A.
    expect(outcome.kind === "redirect" && outcome.to.startsWith("/app/leads/"), "control: the write succeeded in Alice's own workspace").toBe(true);
    const leadId = outcome.kind === "redirect" ? outcome.to.split("/").pop() : undefined;
    const [created] = await t.db.select().from(leads).where(eq(leads.id, leadId ?? ""));
    expect(created?.workspaceId, "the lead must land in Alice's own workspace, not the forged one").toBe(t.a.workspaceId);
    observe("http.forged-cookie", { outcome: outcome.kind, landedIn: created?.workspaceId === t.a.workspaceId ? "A" : "OTHER" });
  });

  it("Alice posting Bob's identifiers through her own session changes nothing in Bob's workspace", async () => {
    const actions = await import("@/app/app/crm/actions");
    const before = await t.snapshot(t.b.workspaceId);
    const attempts: Array<() => Promise<unknown>> = [
      () => actions.changeDealStageAction(idle, form({ leadId: t.b.leadId, stage: "won" })),
      () => actions.addCrmNoteAction(idle, form({ leadId: t.b.leadId, body: "Cross-tenant note" })),
      () => actions.addCrmTaskAction(idle, form({ leadId: t.b.leadId, title: "Cross-tenant task" })),
      () => actions.createCrmLeadAction(idle, form({ companyId: t.b.companyId, title: "Cross-tenant lead" })),
    ];
    const kinds: string[] = [];
    for (const call of attempts) kinds.push((await act(t.users.alice.id, undefined, call)).kind);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(before);
    observe("http.foreign-ids-via-actions", { kinds, victimUnchanged: true });
  });

  it("unauthenticated, suspended, unaffiliated and platform-admin callers are all turned away without a write", async () => {
    const { createCrmLeadAction } = await import("@/app/app/crm/actions");
    const beforeA = await t.snapshot(t.a.workspaceId);
    const beforeB = await t.snapshot(t.b.workspaceId);
    const call = () => createCrmLeadAction(idle, form({ companyId: t.a.companyId, title: "Should never exist" }));
    const callers: Array<[string, string | null]> = [
      ["unauthenticated", null], ["suspended member", t.users.suspendedA.id], ["no membership", t.users.outsider.id], ["platform admin", t.users.platformAdmin.id],
    ];
    const kinds: Record<string, string> = {};
    for (const [label, id] of callers) {
      const outcome = await act(id, t.a.workspaceId, call);
      kinds[label] = outcome.kind;
      expect(["unauthenticated", "redirect", "notFound"], `${label} must be turned away`).toContain(outcome.kind);
    }
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(beforeB);
    observe("http.denied-callers", kinds);
  });

  it("a member suspended after sign-in loses access on the very next request", async () => {
    const { createCrmLeadAction } = await import("@/app/app/crm/actions");
    const { workspaceMembers } = await import("@/server/db/schema");
    const { and, eq } = await import("drizzle-orm");
    await t.db.update(workspaceMembers).set({ status: "suspended" }).where(and(eq(workspaceMembers.userId, t.users.removedA.id), eq(workspaceMembers.workspaceId, t.a.workspaceId)));
    // Fingerprint after the (administrative) suspension, so only the denied request can move it.
    const before = await t.snapshot(t.a.workspaceId);
    const outcome = await act(t.users.removedA.id, t.a.workspaceId, () => createCrmLeadAction(idle, form({ companyId: t.a.companyId, title: "Stale session lead" })));
    expect(["redirect", "notFound"]).toContain(outcome.kind);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
    observe("http.stale-session", { outcome: outcome.kind });
  });

  it("selectWorkspaceAction refuses a workspace the caller is not an active member of", async () => {
    const { selectWorkspaceAction } = await import("@/app/app/actions");
    cookieWrites.length = 0;
    const outcome = await act(t.users.alice.id, undefined, () => selectWorkspaceAction(form({ workspaceId: t.b.workspaceId })));
    observe("http.select-foreign-workspace", { outcome: outcome.kind, cookieWrites: cookieWrites.length });
    expect(cookieWrites, "the active-workspace cookie must not be set to a foreign workspace").toEqual([]);
    const own = await act(t.users.alice.id, undefined, () => selectWorkspaceAction(form({ workspaceId: t.a.workspaceId })));
    expect(own.kind, "control: selecting her own workspace works").not.toBe("error");
  });
});
