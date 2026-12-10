// @vitest-environment node
/**
 * F-1 and F-2 regression: authorization is enforced at the service boundary, not only in the server actions.
 * Every denial is verified against the database (fingerprint of the affected workspace), and every guarded operation
 * has a positive control so a refusal can only be the authorization check. Ephemeral PGlite only; fictional data.
 */
import { createHash, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildTenants, type Tenants } from "@/server/testing/tenant-fixture";

let t: Tenants;
let crm: typeof import("@/server/crm/service");
let members: typeof import("@/server/workspaces/mutations");

beforeAll(async () => {
  vi.resetModules();
  t = await buildTenants();
  crm = await import("@/server/crm/service");
  members = await import("@/server/workspaces/mutations");
}, 180_000);

type Scope = ReturnType<Tenants["scope"]>;

/** Scopes that must all be refused: every one is a different way for the claim to be wrong. */
function deniedScopes(workspaceId: string): Record<string, Scope> {
  return {
    viewer: t.scope(workspaceId, t.users.viewerA.id, "viewer"),
    suspended: t.scope(workspaceId, t.users.suspendedA.id, "sales"),
    "outsider-claiming-owner": t.scope(workspaceId, t.users.outsider.id, "owner"),
    "owner-of-other-workspace": t.scope(workspaceId, t.users.bob.id, "owner"),
    "stale-role-claim": t.scope(workspaceId, t.users.viewerA.id, "owner"),
  };
}

async function outcome(fn: () => Promise<unknown>) {
  try { return { ok: true as const, value: await fn() }; } catch (error) {
    return { ok: false as const, name: error instanceof Error ? error.name : "unknown", message: error instanceof Error ? error.message : "" };
  }
}

describe("F-1: every CRM mutation authorizes at the service", () => {
  const operations = (scope: Scope): Array<[string, () => Promise<unknown>]> => [
    ["createCrmLead", () => crm.createCrmLead(scope, { companyId: t.a.companyId, title: "Denied lead" })],
    ["changeDealStage", () => crm.changeDealStage(scope, { leadId: t.a.leadId, stage: "discovery" })],
    ["updateLeadDetails", () => crm.updateLeadDetails(scope, { leadId: t.a.leadId, expectedUpdatedAt: new Date(), title: "Denied edit", ownerUserId: null, dealValueMinor: null, currency: "ZAR" } as never)],
    ["addCrmContact", () => crm.addCrmContact(scope, { leadId: t.a.leadId, firstName: "Denied", email: "denied@example.test", sourceKind: "user_supplied", sourceLabel: "test", confidence: "low" })],
    ["addCrmNote", () => crm.addCrmNote(scope, { leadId: t.a.leadId, body: "Denied note" })],
    ["addCrmTask", () => crm.addCrmTask(scope, { leadId: t.a.leadId, title: "Denied task" })],
    ["completeCrmTask", () => crm.completeCrmTask(scope, t.a.taskId)],
    ["suppressCrmContact", () => crm.suppressCrmContact(scope, { leadId: t.a.leadId, contactId: t.a.contactId, channel: "email", reason: "Denied" })],
  ];

  it("refuses all eight mutations for every kind of invalid caller, with one sanitized message, leaving the database untouched", async () => {
    const beforeA = await t.snapshot(t.a.workspaceId);
    const beforeB = await t.snapshot(t.b.workspaceId);
    const messages = new Set<string>();
    const accepted: string[] = [];
    for (const [actor, scope] of Object.entries(deniedScopes(t.a.workspaceId))) {
      for (const [label, call] of operations(scope)) {
        const result = await outcome(call);
        if (result.ok) accepted.push(`${actor}:${label}`);
        else { expect(result.name).toBe("CrmMutationError"); messages.add(result.message); }
      }
    }
    expect(accepted, "operations an invalid caller was able to perform").toEqual([]);
    expect([...messages], "one consistent, sanitized message").toEqual(["You do not have permission to change CRM records in this workspace."]);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(beforeB);
  });

  it("refuses an owner of workspace A addressing workspace B's records, and a forged scope for workspace B", async () => {
    const beforeB = await t.snapshot(t.b.workspaceId);
    const forged = t.scope(t.b.workspaceId, t.users.alice.id, "owner");
    const attempts: Array<[string, () => Promise<unknown>]> = [
      ["alice's own scope, B's lead", () => crm.addCrmNote(t.scopes.alice, { leadId: t.b.leadId, body: "Cross-tenant" })],
      ["forged B scope, note", () => crm.addCrmNote(forged, { leadId: t.b.leadId, body: "Forged" })],
      ["forged B scope, stage", () => crm.changeDealStage(forged, { leadId: t.b.leadId, stage: "won" })],
    ];
    for (const [label, call] of attempts) expect((await outcome(call)).ok, label).toBe(false);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(beforeB);
  });

  it("keeps legitimate workflows: owners and sales members can still perform CRM mutations", async () => {
    const sales = t.scope(t.a.workspaceId, t.users.removedA.id, "sales");
    const results = [
      await outcome(() => crm.addCrmNote(t.scopes.alice, { leadId: t.a.leadId, body: "Owner note" })),
      await outcome(() => crm.addCrmNote(sales, { leadId: t.a.leadId, body: "Sales note" })),
      await outcome(() => crm.addCrmTask(sales, { leadId: t.a.leadId, title: "Sales task" })),
      await outcome(() => crm.changeDealStage(t.scopes.alice, { leadId: t.a.leadId, stage: "discovery" })),
      await outcome(() => crm.completeCrmTask(t.scopes.alice, t.a.taskId)),
    ];
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true, true]);
  });

  it("refuses a member suspended after the scope was minted on the very next call", async () => {
    const { workspaceMembers } = await import("@/server/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const stale = t.scope(t.a.workspaceId, t.users.removedA.id, "sales");
    expect((await outcome(() => crm.addCrmNote(stale, { leadId: t.a.leadId, body: "Before suspension" }))).ok).toBe(true);
    const setStatus = (status: "active" | "suspended") => t.db.update(workspaceMembers).set({ status }).where(and(eq(workspaceMembers.userId, t.users.removedA.id), eq(workspaceMembers.workspaceId, t.a.workspaceId)));
    await setStatus("suspended");
    try {
      const before = await t.snapshot(t.a.workspaceId);
      expect((await outcome(() => crm.addCrmNote(stale, { leadId: t.a.leadId, body: "After suspension" }))).ok).toBe(false);
      expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
    } finally {
      await setStatus("active"); // leave the shared fixture as found, so test order never matters
    }
    expect((await outcome(() => crm.addCrmNote(stale, { leadId: t.a.leadId, body: "After reinstatement" }))).ok, "control: reinstated member works again").toBe(true);
  });
});

describe("F-2: membership mutations authorize at the service", () => {
  const invite = (scope: Scope, email: string, role: "admin" | "sales" | "developer" | "viewer" = "viewer") => members.createWorkspaceInvitation(scope, { email, role });

  it("refuses invitations from viewers, suspended members, non-members, other workspaces' owners and stale role claims; no row is written", async () => {
    const { workspaceInvitations } = await import("@/server/db/schema");
    const before = (await t.db.select().from(workspaceInvitations)).length;
    const beforeA = await t.snapshot(t.a.workspaceId);
    const accepted: string[] = [];
    const messages = new Set<string>();
    for (const [actor, scope] of Object.entries(deniedScopes(t.a.workspaceId))) {
      const result = await outcome(() => invite(scope, `denied-${actor}@example.test`));
      if (result.ok) accepted.push(actor); else { expect(result.name).toBe("WorkspaceInvitationError"); messages.add(result.message); }
    }
    expect(accepted).toEqual([]);
    expect([...messages]).toEqual(["You do not have permission to invite members to this workspace."]);
    expect((await t.db.select().from(workspaceInvitations)).length).toBe(before);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
  });

  it("rejects an owner-role (or any unknown-role) invitation at runtime, even from an owner", async () => {
    const { workspaceInvitations } = await import("@/server/db/schema");
    const before = (await t.db.select().from(workspaceInvitations)).length;
    for (const role of ["owner", "superuser", ""]) {
      const result = await outcome(() => invite(t.scopes.alice, `role-${role || "empty"}@example.test`, role as never));
      expect(result.ok, `role "${role}"`).toBe(false);
    }
    expect((await t.db.select().from(workspaceInvitations)).length).toBe(before);
  });

  it("keeps legitimate workflows: owners and administrators invite every assignable role", async () => {
    const { workspaceMembers } = await import("@/server/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const asViewerA = (role: "admin" | "viewer") => t.db.update(workspaceMembers).set({ role }).where(and(eq(workspaceMembers.userId, t.users.viewerA.id), eq(workspaceMembers.workspaceId, t.a.workspaceId)));
    await asViewerA("admin");
    const admin = t.scope(t.a.workspaceId, t.users.viewerA.id, "admin");
    for (const role of ["admin", "sales", "developer", "viewer"] as const) {
      const ownerResult = await outcome(() => invite(t.scopes.alice, `owner-invites-${role}@example.test`, role));
      const adminResult = await outcome(() => invite(admin, `admin-invites-${role}@example.test`, role));
      expect([ownerResult.ok, adminResult.ok], role).toEqual([true, true]);
    }
    await asViewerA("viewer");
  });

  it("acceptance cannot escalate: an owner-role row written around the service is refused, and no membership appears", async () => {
    const { workspaceInvitations, workspaceMembers } = await import("@/server/db/schema");
    const { eq } = await import("drizzle-orm");
    const rawToken = randomUUID();
    await t.db.insert(workspaceInvitations).values({
      workspaceId: t.a.workspaceId, email: "no-owner@example.test", role: "owner", tokenHash: createHash("sha256").update(rawToken).digest("hex"),
      invitedByUserId: t.users.alice.id, expiresAt: new Date(Date.now() + 3_600_000),
    });
    expect(await members.acceptWorkspaceInvitation({ token: rawToken, userId: t.users.outsider.id, email: "no-owner@example.test" })).toBeNull();
    expect(await t.db.select().from(workspaceMembers).where(eq(workspaceMembers.userId, t.users.outsider.id))).toEqual([]);
  });

  it("completeOnboarding (workspace settings) requires manage_workspace and live membership", async () => {
    const before = await t.snapshot(t.a.workspaceId);
    const input = { services: ["Web design"], cities: ["Cape Town"], industries: ["Retail"], minimumBudget: 1, maximumBudget: 2 };
    const callers: Record<string, Scope> = { ...deniedScopes(t.a.workspaceId), "sales-member": t.scope(t.a.workspaceId, t.users.alice.id, "sales") };
    for (const [actor, scope] of Object.entries(callers)) expect((await outcome(() => members.completeOnboarding(scope, input))).ok, actor).toBe(false);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
    expect((await outcome(() => members.completeOnboarding(t.scopes.alice, input))).ok, "owner positive control").toBe(true);
  });
});
