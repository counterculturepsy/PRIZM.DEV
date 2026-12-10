// @vitest-environment node
//
// Dynamic multi-tenant isolation suite (service layer). Fictional data only, ephemeral PGlite database, real migrations,
// real services. Alice owns workspace A, Bob owns workspace B. Every denied cross-tenant operation is judged by the
// victim workspace's row-level fingerprint, not by the error that came back.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTenants, MARKER, pdfBytes, type Tenants } from "./testing/tenant-fixture";

let t: Tenants;

beforeAll(async () => {
  vi.resetModules();
  // Fictional, test-only values so the context layer's environment validation passes. No real credential is read or loaded.
  vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3100");
  vi.stubEnv("AUTH_SECRET", "isolation-suite-fictional-secret-0123456789");
  // Never dialled: "@/server/db" is replaced by the in-memory PGlite instance. Present only so env validation passes.
  vi.stubEnv("DATABASE_URL", "postgres://fictional:fictional@127.0.0.1:1/never_connected");
  vi.stubEnv("AUDIT_USER_AGENT", "PrizmIsolationSuite/0.0 (+https://example.test)");
  // Queueing an audit only inserts a row; the worker that would crawl is never started here. The availability gate is
  // replaced (as its own comment prescribes) instead of loading the real audit environment, which would demand DATABASE_URL.
  vi.doMock("@/server/audits/availability", () => ({ isWebsiteAuditingEnabled: () => true }));
  t = await buildTenants();
}, 180_000);

afterAll(async () => {
  await t?.client.close();
});

type Outcome = Readonly<{ ok: true; value: unknown } | { ok: false; name: string; code: string; message: string }>;

async function run(fn: () => unknown): Promise<Outcome> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    const e = error as { name?: string; code?: unknown; message?: string };
    return { ok: false, name: e.name ?? "Error", code: typeof e.code === "string" ? e.code : "", message: e.message ?? "" };
  }
}

function observe(boundary: string, detail: Record<string, unknown>) {
  process.stdout.write(`EVIDENCE ${JSON.stringify({ boundary, ...detail })}\n`);
}

/** A resolved result is only acceptable when it reports that nothing happened. */
function isNoop(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return v["changed"] === false || v["revoked"] === false || v["purged"] === 0 || v["created"] === false;
}

/**
 * Runs a cross-tenant mutation, then proves the victim workspace is byte-identical. The attempt must either be rejected or
 * resolve with an explicit "nothing changed" result; the fingerprint is the primary evidence either way.
 */
async function denied(label: string, fn: () => unknown, victim: string = t.b.workspaceId): Promise<Outcome> {
  const before = await t.snapshot(victim);
  const outcome = await run(fn);
  const after = await t.snapshot(victim);
  expect(after, `${label}: victim workspace changed`).toEqual(before);
  expect(outcome.ok ? isNoop(outcome.value) : true, `${label}: resolved without reporting a no-op`).toBe(true);
  observe(label, { outcome: outcome.ok ? "resolved" : `${outcome.name}${outcome.code ? `:${outcome.code}` : ""}`, victimUnchanged: true });
  return outcome;
}

const text = (value: unknown) => JSON.stringify(value) ?? "";
/** A private, approved pack in workspace A, so lifecycle tests never mutate the shared fixture pack other tests rely on. */
async function freshApprovedPack(label: string): Promise<string> {
  const { packs } = t.services;
  const pack = await packs.createKitPack(t.scopes.alice, { kitId: t.a.kitId, templateKey: "senior_developer_application", title: `Isolation ${label}`, recipientName: "Sam Recruiter", caseStudyIds: [t.a.caseStudyId], assetIds: [t.a.assetId] });
  await packs.approveKitPack(t.scopes.alice, pack.packId);
  return pack.packId;
}

const noLeak = (value: unknown) => {
  const body = text(value);
  expect(body).not.toContain(MARKER.beta);
  expect(body).not.toContain(t.b.workspaceId);
};

describe("read isolation: Alice (workspace A) against Bob's (workspace B) records", () => {
  it("returns nothing for foreign record identifiers and gives the same answer as for a nonexistent id", async () => {
    const { crmQueries, proposals, library, packs, campaigns } = t.services;
    const alice = t.scopes.alice;
    const probes: ReadonlyArray<readonly [string, (id: string) => unknown, string]> = [
      ["crm.getCrmLead", (id) => crmQueries.getCrmLead(alice, id), t.b.leadId],
      ["crm.getLeadIdForCompany", (id) => crmQueries.getLeadIdForCompany(alice, id), t.b.companyId],
      ["proposals.getProposal", (id) => proposals.getProposal(alice, id), t.b.proposalId],
      ["kits.getKitAsset", (id) => library.getKitAsset(alice, id), t.b.assetId],
      ["kits.getKitAssetFile", (id) => library.getKitAssetFile(alice, id), t.b.assetId],
      ["kits.getCapabilityKit", (id) => library.getCapabilityKit(alice, id), t.b.kitId],
      ["kits.getKitPack", (id) => packs.getKitPack(alice, id), t.b.packId],
      ["kits.getKitPackPdf", (id) => packs.getKitPackPdf(alice, id), t.b.packId],
      ["campaigns.getCampaign", (id) => campaigns.getCampaign(alice, id), t.b.campaignId],
    ];
    for (const [label, call, foreignId] of probes) {
      const foreign = await run(() => call(foreignId));
      const missing = await run(() => call(randomUUID()));
      noLeak(foreign);
      expect(foreign, `${label}: a foreign id must look exactly like a missing id`).toEqual(missing);
      observe(label, { foreign: foreign.ok ? "null/empty" : `${foreign.name}:${foreign.code}`, indistinguishableFromMissing: true });
    }
  });

  it("never lists the other tenant's rows through any list or aggregate query", async () => {
    const { crmQueries, proposals, library, packs, campaigns } = t.services;
    const alice = t.scopes.alice;
    const { listCompanies, listSavedSearches, countCompanies } = await import("./prospecting/queries");
    const { listWebsiteAudits, listAuditCandidates } = await import("./audits/queries");
    const { listOpportunityFeed } = await import("./opportunities/queries");
    const { listWorkspaceMembers, listPendingInvitations, listServices } = await import("./workspaces/queries");
    const { getAnalyticsSnapshot } = await import("./analytics/queries");
    const lists: ReadonlyArray<readonly [string, () => unknown]> = [
      ["crm.listCrmLeads", () => crmQueries.listCrmLeads(alice)],
      ["crm.listCrmContacts", () => crmQueries.listCrmContacts(alice)],
      ["crm.listCrmTasks", () => crmQueries.listCrmTasks(alice)],
      ["crm.listCrmActivities", () => crmQueries.listCrmActivities(alice)],
      ["crm.listLeadCandidates", () => crmQueries.listLeadCandidates(alice)],
      ["crm.listActiveWorkspaceMembers", () => crmQueries.listActiveWorkspaceMembers(alice)],
      ["prospecting.listCompanies", () => listCompanies(alice)],
      ["prospecting.listSavedSearches", () => listSavedSearches(alice)],
      ["audits.listWebsiteAudits", () => listWebsiteAudits(alice)],
      ["audits.listAuditCandidates", () => listAuditCandidates(alice)],
      ["opportunities.listOpportunityFeed", () => listOpportunityFeed(alice)],
      ["proposals.listProposals", () => proposals.listProposals(alice)],
      ["kits.listKitAssets", () => library.listKitAssets(alice, { includeArchived: true })],
      ["kits.listCapabilityKits", () => library.listCapabilityKits(alice, { includeArchived: true })],
      ["kits.listCaseStudies", () => library.listCaseStudies(alice, { includeArchived: true })],
      ["kits.listKitPacks", () => packs.listKitPacks(alice)],
      ["kits.listKitShareLinks(foreign pack)", () => packs.listKitShareLinks(alice, t.b.packId)],
      ["kits.listKitAccessEvents(foreign pack)", () => packs.listKitAccessEvents(alice, t.b.packId)],
      ["kits.listPackAttachments(foreign pack)", () => packs.listPackAttachments(alice, t.b.packId)],
      ["kits.listApprovedPacks", () => packs.listApprovedPacks(alice)],
      ["campaigns.listCampaigns", () => campaigns.listCampaigns(alice)],
      ["campaigns.listCampaignTemplates", () => campaigns.listCampaignTemplates(alice)],
      ["workspaces.listWorkspaceMembers", () => listWorkspaceMembers(alice)],
      ["workspaces.listPendingInvitations", () => listPendingInvitations(alice)],
      ["workspaces.listServices", () => listServices(alice)],
      ["analytics.getAnalyticsSnapshot", () => getAnalyticsSnapshot(alice)],
    ];
    for (const [label, call] of lists) {
      const result = await run(call);
      expect(result.ok, `${label} should resolve for the owner of A`).toBe(true);
      noLeak(result.ok ? result.value : result);
      expect(text(result.ok ? result.value : ""), label).not.toContain("bob@example.test");
    }
    const { companies } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    const ownCompanies = await t.db.select({ id: companies.id }).from(companies).where(eq(companies.workspaceId, t.a.workspaceId));
    expect(await countCompanies(alice), "exactly A's own companies, whatever other tests added").toBe(ownCompanies.length);
    observe("lists.no-foreign-rows", { checked: lists.length + 1 });
  });

  it("scopes search filters, saved searches and the client-acquisition dashboard to the caller's workspace", async () => {
    const { listCompanies, countCompanyMatches } = await import("./prospecting/queries");
    const { getClientAcquisitionDashboard, parseDashboardFilters } = await import("./dashboard/queries");
    const alice = t.scopes.alice;
    // Searching for the other tenant's marker must find nothing in this tenant.
    expect(await listCompanies(alice, { q: MARKER.beta })).toHaveLength(0);
    expect(await countCompanyMatches(alice, { q: MARKER.beta })).toBe(0);
    expect(await listCompanies(alice, { q: MARKER.alpha })).toHaveLength(1);
    const dashboard = await getClientAcquisitionDashboard(alice, parseDashboardFilters({}), new Date("2026-12-10T00:00:00Z"));
    noLeak(dashboard);
    observe("search+dashboard", { crossSearchRows: 0 });
  });

  it("does not let a manipulated workspace identifier in the input widen a read", async () => {
    const { crmQueries } = t.services;
    // The scope is minted server-side from the verified membership; the services take no workspace id from the caller,
    // so the only manipulation available is the scope object itself. A forged scope that names B for Alice is rejected
    // by role/membership checks on every revalidating service (see the role suite); here we pin the schema boundary:
    expect(() => t.scope("not-a-uuid", t.users.alice.id, "owner")).toThrow();
    expect(() => t.scope(t.b.workspaceId, t.users.alice.id, "superuser" as never)).toThrow();
    const forged = t.scope(t.b.workspaceId, t.users.alice.id, "owner");
    // Alice has no membership in B. Services that revalidate must refuse; record which ones do not.
    const proposalRead = await run(() => t.services.proposals.getProposal(forged, t.b.proposalId));
    const campaignRead = await run(() => t.services.campaigns.getCampaign(forged, t.b.campaignId));
    const crmRead = await run(() => crmQueries.getCrmLead(forged, t.b.leadId));
    observe("forged-scope-read", {
      proposals: proposalRead.ok ? (proposalRead.value ? "LEAKED" : "null") : proposalRead.name,
      campaigns: campaignRead.ok ? (campaignRead.value ? "LEAKED" : "null") : campaignRead.name,
      crm: crmRead.ok ? (crmRead.value ? "SERVES-FORGED-SCOPE" : "null") : crmRead.name,
    });
    expect(proposalRead.ok ? proposalRead.value : null).toBeNull();
  });
});

describe("write isolation: Alice attempts to mutate Bob's workspace", () => {
  it("cannot create, change or annotate Bob's CRM records", async () => {
    const { crm } = t.services;
    const alice = t.scopes.alice;
    const results = [
      await denied("crm.createCrmLead(foreign company)", () => crm.createCrmLead(alice, { companyId: t.b.companyId, title: "Cross tenant" })),
      await denied("crm.changeDealStage(foreign lead)", () => crm.changeDealStage(alice, { leadId: t.b.leadId, stage: "discovery" })),
      await denied("crm.updateLeadDetails(foreign lead)", () => crm.updateLeadDetails(alice, { leadId: t.b.leadId, expectedUpdatedAt: new Date(), title: "Hijacked", ownerUserId: t.users.alice.id, dealValueMinor: 1, currency: "ZAR", expectedCloseAt: null })),
      await denied("crm.addCrmContact(foreign lead)", () => crm.addCrmContact(alice, { leadId: t.b.leadId, firstName: "Injected", email: "injected@example.test", sourceKind: "user_supplied", sourceLabel: "Client referral", confidence: "medium" })),
      await denied("crm.addCrmNote(foreign lead)", () => crm.addCrmNote(alice, { leadId: t.b.leadId, body: "Injected note" })),
      await denied("crm.addCrmTask(foreign lead)", () => crm.addCrmTask(alice, { leadId: t.b.leadId, title: "Injected task" })),
      await denied("crm.completeCrmTask(foreign task)", () => crm.completeCrmTask(alice, t.b.taskId)),
      await denied("crm.suppressCrmContact(foreign contact)", () => crm.suppressCrmContact(alice, { leadId: t.b.leadId, contactId: t.b.contactId, channel: "email", reason: "Injected suppression" })),
    ];
    for (const result of results) expect(result.ok, "a cross-tenant CRM write must be rejected, not silently accepted").toBe(false);
  });

  it("cannot assign work to, or hand ownership to, a user outside the workspace (reassignment boundary)", async () => {
    const { crm } = t.services;
    const alice = t.scopes.alice;
    const lead = await t.services.crmQueries.getCrmLead(alice, t.a.leadId);
    expect(lead).not.toBeNull();
    const beforeA = await t.snapshot(t.a.workspaceId);
    const task = await run(() => crm.addCrmTask(alice, { leadId: t.a.leadId, title: "Assigned to a foreign user", assignedToUserId: t.users.bob.id }));
    const owner = await run(() => crm.updateLeadDetails(alice, { leadId: t.a.leadId, expectedUpdatedAt: lead!.updatedAt, title: lead!.title, ownerUserId: t.users.bob.id, dealValueMinor: null, currency: "ZAR", expectedCloseAt: null }));
    expect(task.ok, "assigning a task to a non-member must be refused").toBe(false);
    expect(owner.ok, "making a non-member the lead owner must be refused").toBe(false);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
    observe("reassign-to-foreign-user", { task: task.ok ? "ACCEPTED" : "refused", owner: owner.ok ? "ACCEPTED" : "refused" });
  });

  it("cannot revise, approve or attach to Bob's proposals and kits, nor bind new records to his ids", async () => {
    const { proposals, library, packs } = t.services;
    const alice = t.scopes.alice;
    const proposalInput = { requestKey: randomUUID(), title: "Cross tenant", summary: "Review", scope: "Build", deliverables: "Website", assumptions: "None", exclusions: "Hosting", timeline: "4 weeks", discountMinor: 0, items: [{ description: "Implementation", quantity: 1, unitAmountMinor: 10_000 }] };
    const results = [
      await denied("proposals.createProposal(foreign lead)", () => proposals.createProposal(alice, { ...proposalInput, leadId: t.b.leadId })),
      await denied("proposals.reviseProposal(foreign proposal)", () => proposals.reviseProposal(alice, t.b.proposalId, { ...proposalInput, leadId: t.b.leadId })),
      await denied("proposals.approveProposal(foreign proposal)", () => proposals.approveProposal(alice, { proposalId: t.b.proposalId, note: "Approved by an outsider" })),
      await denied("kits.uploadKitAsset(foreign asset id)", async () => library.uploadKitAsset(alice, { assetId: t.b.assetId, filename: "x.pdf", bytes: await pdfBytes() })),
      await denied("kits.setKitStatus(foreign kit)", () => library.setKitStatus(alice, t.b.kitId, "archived")),
      await denied("kits.setCaseStudyStatus(foreign study)", () => library.setCaseStudyStatus(alice, t.b.caseStudyId, "archived")),
      await denied("kits.createKitPack(foreign kit)", () => packs.createKitPack(alice, { kitId: t.b.kitId, templateKey: "senior_developer_application", title: "Cross pack", recipientName: "Sam", caseStudyIds: [t.b.caseStudyId], assetIds: [] })),
      await denied("kits.approveKitPack(foreign pack)", () => packs.approveKitPack(alice, t.b.packId)),
      await denied("kits.createKitShareLink(foreign pack)", () => packs.createKitShareLink(alice, { packId: t.b.packId, days: 3 })),
      await denied("kits.revokeKitShareLink(foreign link)", () => packs.revokeKitShareLink(alice, t.b.shareLinkId)),
      await denied("kits.attachKitPack(foreign pack -> own lead)", () => packs.attachKitPack(alice, { packId: t.b.packId, target: { type: "lead", id: t.a.leadId } })),
      await denied("kits.attachKitPack(own pack -> foreign lead)", () => packs.attachKitPack(alice, { packId: t.a.packId, target: { type: "lead", id: t.b.leadId } })),
    ];
    // Every attempt was rejected or reported a no-op (enforced inside denied()); nothing may have taken effect.
    expect(results.filter((result) => result.ok && !isNoop(result.value))).toEqual([]);
  });

  it("answers a foreign id exactly as it answers a missing id, even for no-op writes (no existence oracle)", async () => {
    const { library, packs } = t.services;
    const alice = t.scopes.alice;
    const probes: ReadonlyArray<readonly [string, (id: string) => unknown, string]> = [
      ["kits.setKitStatus", (id) => library.setKitStatus(alice, id, "archived"), t.b.kitId],
      ["kits.setCaseStudyStatus", (id) => library.setCaseStudyStatus(alice, id, "archived"), t.b.caseStudyId],
      ["kits.revokeKitShareLink", (id) => packs.revokeKitShareLink(alice, id), t.b.shareLinkId],
      ["kits.approveKitPack", (id) => packs.approveKitPack(alice, id), t.b.packId],
    ];
    for (const [label, call, foreignId] of probes) {
      const foreign = await run(() => call(foreignId));
      const missing = await run(() => call(randomUUID()));
      expect(foreign, `${label}: foreign and missing ids must be indistinguishable`).toEqual(missing);
    }
  });

  it("cannot drive Bob's campaigns, templates or enrollments", async () => {
    const { campaigns } = t.services;
    const alice = t.scopes.alice;
    const results = [
      await denied("campaigns.saveCampaignStep(foreign campaign)", () => campaigns.saveCampaignStep(alice, { campaignId: t.b.campaignId, templateId: t.a.templateId, position: 1, delayDays: 0 })),
      await denied("campaigns.saveCampaignStep(own campaign, foreign template)", () => campaigns.saveCampaignStep(alice, { campaignId: t.a.campaignId, templateId: t.b.templateId, position: 1, delayDays: 0 })),
      await denied("campaigns.enrollCampaignRecipient(foreign campaign+contact)", () => campaigns.enrollCampaignRecipient(alice, { campaignId: t.b.campaignId, contactId: t.b.contactId, contactBasis: "Cross-tenant enrollment attempt" })),
      await denied("campaigns.enrollCampaignRecipient(own campaign, foreign contact)", () => campaigns.enrollCampaignRecipient(alice, { campaignId: t.a.campaignId, contactId: t.b.contactId, contactBasis: "Cross-tenant enrollment attempt" })),
      await denied("campaigns.reviewCampaign(foreign campaign)", () => campaigns.reviewCampaign(alice, { campaignId: t.b.campaignId, note: "Approved by an outsider" })),
    ];
    for (const result of results) expect(result.ok, "a cross-tenant campaign write must be rejected").toBe(false);
  });

  it("cannot queue audits against, or import into, Bob's workspace (bulk and workflow triggers)", async () => {
    const { queueWebsiteAudit } = await import("./audits/service");
    const { importCompanyCsv } = await import("./prospecting/imports");
    const alice = t.scopes.alice;
    // Positive control: the feature is on and Alice can queue her own company, so a refusal below can only be the tenant check.
    const own = await run(() => queueWebsiteAudit(alice, { companyId: t.a.companyId, authorizationConfirmed: true }));
    expect(own.ok, "control: Alice must be able to queue an audit for her own company").toBe(true);
    const queued = await denied("audits.queueWebsiteAudit(foreign company)", () => queueWebsiteAudit(alice, { companyId: t.b.companyId, authorizationConfirmed: true }));
    expect(queued.ok).toBe(false);
    expect(queued, "a foreign company must look exactly like a missing one").toEqual(await run(() => queueWebsiteAudit(alice, { companyId: randomUUID(), authorizationConfirmed: true })));
    // A bulk CSV import that collides with Bob's dedupe key must write only into Alice's workspace.
    const before = await t.snapshot(t.b.workspaceId);
    const imported = await run(() => importCompanyCsv(alice, `name,website,external_id\nCollision Probe Studio,${"beta"}.example.test,iso-beta`));
    expect(imported.ok).toBe(true);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(before);
    observe("bulk-import-collision", { result: imported.ok ? imported.value : "error", victimUnchanged: true });
  });

  it("cannot purge Bob's archived documents through a bulk delete", async () => {
    const { library } = t.services;
    // A throwaway archived document in B, so the pack-bound document used by other tests is not disturbed.
    const spare = await library.uploadKitAsset(t.scopes.bob, { title: "Spare", filename: "spare.pdf", bytes: await pdfBytes() });
    await library.archiveKitAsset(t.scopes.bob, spare.assetId);
    const purge = await denied("kits.purgeArchivedKitAssets(owner of A, far-future cutoff)", () => library.purgeArchivedKitAssets(t.scopes.alice, new Date(Date.now() + 86_400_000)));
    expect(purge.ok).toBe(true);
    expect(await library.getKitAsset(t.scopes.bob, spare.assetId), "B's archived document must survive A's bulk purge").not.toBeNull();
  });

  it("cannot reuse a discovery candidate token signed for another workspace", async () => {
    const { signCandidate, verifyCandidate } = await import("./prospecting/candidate-token");
    const secret = "tenant-isolation-candidate-secret-0123456789";
    const now = new Date("2026-12-10T10:00:00Z");
    const source = { value: "Fixture Studio", kind: "observed" as const, confidence: "high" as const, source: "fixture", observedAt: now.toISOString() };
    const token = signCandidate(secret, t.b.workspaceId, { provider: "fixture", country: "ZA", record: { externalId: "iso-1", name: source } as never, provenance: {} }, now);
    expect(verifyCandidate(secret, t.b.workspaceId, token, now)).not.toBeNull();
    expect(verifyCandidate(secret, t.a.workspaceId, token, now), "a token minted for B must not verify for A").toBeNull();
    expect(verifyCandidate(secret, t.b.workspaceId, token, new Date(now.getTime() + 2 * 60 * 60 * 1000)), "an expired token must not verify").toBeNull();
    expect(verifyCandidate(`${secret}-rotated`, t.b.workspaceId, token, now), "a token signed with another secret must not verify").toBeNull();
    expect(verifyCandidate(secret, t.b.workspaceId, `${token.slice(0, -2)}xx`, now), "a tampered token must not verify").toBeNull();
  });
});

describe("role-based authorization inside workspace A", () => {
  // Several tests change memberships. Restore the canonical roster before each one so test order never matters.
  beforeEach(async () => {
    const { workspaceMembers } = await import("./db/schema");
    const { and, eq, inArray } = await import("drizzle-orm");
    await t.db.delete(workspaceMembers).where(inArray(workspaceMembers.userId, [t.users.outsider.id, t.users.platformAdmin.id]));
    const roster: ReadonlyArray<readonly [string, "viewer" | "sales", "active" | "suspended"]> = [
      [t.users.viewerA.id, "viewer", "active"], [t.users.suspendedA.id, "sales", "suspended"], [t.users.removedA.id, "sales", "active"],
    ];
    for (const [userId, role, status] of roster) {
      await t.db.update(workspaceMembers).set({ role, status }).where(and(eq(workspaceMembers.workspaceId, t.a.workspaceId), eq(workspaceMembers.userId, userId)));
    }
  });

  const input = () => ({ requestKey: randomUUID(), title: "Role probe", summary: "Review", scope: "Build", deliverables: "Website", assumptions: "None", exclusions: "Hosting", timeline: "4 weeks", discountMinor: 0, items: [{ description: "Implementation", quantity: 1, unitAmountMinor: 10_000 }] });

  it("viewers cannot perform any restricted mutation (state unchanged)", async () => {
    const { crm, proposals, library, packs, campaigns } = t.services;
    const viewer = t.scopes.viewerA;
    const before = await t.snapshot(t.a.workspaceId);
    const attempts: ReadonlyArray<readonly [string, () => unknown]> = [
      ["crm.createCrmLead", () => crm.createCrmLead(viewer, { companyId: t.a.companyId, title: "Viewer lead" })],
      ["crm.addCrmNote", () => crm.addCrmNote(viewer, { leadId: t.a.leadId, body: "Viewer note" })],
      ["crm.changeDealStage", () => crm.changeDealStage(viewer, { leadId: t.a.leadId, stage: "discovery" })],
      ["proposals.createProposal", () => proposals.createProposal(viewer, { ...input(), leadId: t.a.leadId })],
      ["proposals.approveProposal", () => proposals.approveProposal(viewer, { proposalId: t.a.proposalId, note: "Viewer approval" })],
      ["kits.createCapabilityKit", () => library.createCapabilityKit(viewer, { name: "Viewer kit", content: { profile: { displayName: "V", headline: "H" }, introduction: "I" } })],
      ["kits.approveKitPack", () => packs.approveKitPack(viewer, t.a.packId)],
      ["kits.createKitShareLink", () => packs.createKitShareLink(viewer, { packId: t.a.packId, days: 3 })],
      ["campaigns.createCampaign", () => campaigns.createCampaign(viewer, { name: "Viewer campaign", dailyRecipientCap: 10, requestKey: randomUUID() })],
      ["campaigns.reviewCampaign", () => campaigns.reviewCampaign(viewer, { campaignId: t.a.campaignId, note: "Viewer review of the campaign" })],
    ];
    // Evaluate every attempt before asserting, so one accepted write cannot hide the others.
    const accepted: string[] = [];
    for (const [label, call] of attempts) {
      const outcome = await run(call);
      if (outcome.ok) accepted.push(label);
    }
    observe("viewer-writes", { attempts: attempts.length, acceptedByService: accepted });
    expect(accepted, "writes a viewer was allowed to perform at the service layer").toEqual([]);
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
  });

  it("an invitation is bound to its address, is single-use, and dies at expiry", async () => {
    const { createWorkspaceInvitation, acceptWorkspaceInvitation } = await import("./workspaces/mutations");
    const { workspaceInvitations, workspaceMembers } = await import("./db/schema");
    const { eq, and } = await import("drizzle-orm");
    const invite = await createWorkspaceInvitation(t.scopes.alice, { email: "invitee@example.test", role: "viewer" });
    const token = (invite as { token?: string } | undefined)?.token ?? (invite as { inviteToken?: string } | undefined)?.inviteToken;
    expect(token, "invitation creation must return the one-time token to the inviter").toBeTruthy();
    const mismatch = await acceptWorkspaceInvitation({ token: token!, userId: t.users.outsider.id, email: "someone-else@example.test" });
    expect(mismatch, "a token bound to another address must not be accepted").toBeNull();
    const accepted = await acceptWorkspaceInvitation({ token: token!, userId: t.users.outsider.id, email: "invitee@example.test" });
    expect(accepted).not.toBeNull();
    const memberships = await t.db.select().from(workspaceMembers).where(eq(workspaceMembers.userId, t.users.outsider.id));
    expect(memberships.map((row) => [row.workspaceId, row.role])).toEqual([[t.a.workspaceId, "viewer"]]);
    expect(await acceptWorkspaceInvitation({ token: token!, userId: t.users.outsider.id, email: "invitee@example.test" }), "a used token must not be replayable").toBeNull();
    await t.db.delete(workspaceMembers).where(and(eq(workspaceMembers.userId, t.users.outsider.id), eq(workspaceMembers.workspaceId, t.a.workspaceId)));

    const second = await createWorkspaceInvitation(t.scopes.alice, { email: "late@example.test", role: "sales" });
    const lateToken = (second as { token?: string } | undefined)?.token ?? (second as { inviteToken?: string } | undefined)?.inviteToken;
    await t.db.update(workspaceInvitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(workspaceInvitations.email, "late@example.test"));
    expect(await acceptWorkspaceInvitation({ token: lateToken!, userId: t.users.outsider.id, email: "late@example.test" }), "an expired token must not be accepted").toBeNull();
  });

  // The "no owner invitations" rule and the manage_members check live in the server action (inviteMemberSchema and
  // getWorkspaceContext("manage_members")), not in createWorkspaceInvitation or the database. This test is strict; it is
  // expected to FAIL at the service layer until the service enforces them. The HTTP suite proves the action layer holds.
  it("createWorkspaceInvitation itself refuses role 'owner' and refuses callers without manage_members", async () => {
    const { createWorkspaceInvitation } = await import("./workspaces/mutations");
    const owner = await run(() => createWorkspaceInvitation(t.scopes.alice, { email: "escalate@example.test", role: "owner" as never }));
    const viewerInvite = await run(() => createWorkspaceInvitation(t.scopes.viewerA, { email: "viewer-invite@example.test", role: "viewer" }));
    observe("invitation-service-guards", { ownerRoleAccepted: owner.ok, viewerMayInvite: viewerInvite.ok });
    expect(owner.ok, "an invitation must not be able to mint an owner").toBe(false);
    expect(viewerInvite.ok, "a viewer must not be able to invite").toBe(false);
  });

  it("sales members can work but cannot approve or manage (privilege ceiling)", async () => {
    const { proposals, packs, campaigns } = t.services;
    const sales = t.scope(t.a.workspaceId, t.users.removedA.id, "sales");
    await expect(proposals.createProposal(sales, { ...input(), leadId: t.a.leadId })).resolves.toBeTruthy();
    await expect(proposals.approveProposal(sales, { proposalId: t.a.proposalId, note: "Sales cannot approve" })).rejects.toBeTruthy();
    await expect(packs.approveKitPack(sales, t.a.packId)).rejects.toBeTruthy();
    await expect(campaigns.reviewCampaign(sales, { campaignId: t.a.campaignId, note: "Sales cannot review campaigns" })).rejects.toBeTruthy();
  });

  it("owners keep their intended permissions (positive control)", async () => {
    const { proposals, packs } = t.services;
    await expect(proposals.approveProposal(t.scopes.alice, { proposalId: t.a.proposalId, note: "Owner approves own workspace" })).resolves.not.toThrow();
    await expect(packs.approveKitPack(t.scopes.alice, t.a.packId)).resolves.toBeTruthy();
  });

  it("a client-claimed role cannot elevate privileges: only the server-validated membership role is ever used", async () => {
    const { listUserWorkspaces } = await import("./workspaces/context");
    const memberships = await listUserWorkspaces(t.users.viewerA.id);
    expect(memberships.map((m) => m.role)).toEqual(["viewer"]);
    expect(memberships[0]?.role).not.toBe("owner");
  });

  it("suspended and unaffiliated users get no workspace, and platform administrators get no tenant data", async () => {
    const { listUserWorkspaces, verifyWorkspaceMembership } = await import("./workspaces/context");
    expect(await listUserWorkspaces(t.users.suspendedA.id)).toEqual([]);
    expect(await verifyWorkspaceMembership(t.users.suspendedA.id, t.a.workspaceId)).toBeNull();
    expect(await listUserWorkspaces(t.users.outsider.id)).toEqual([]);
    expect(await listUserWorkspaces(t.users.platformAdmin.id), "platform administration must not imply workspace membership").toEqual([]);
    expect(await verifyWorkspaceMembership(t.users.platformAdmin.id, t.b.workspaceId)).toBeNull();
  });

  it("a stale scope held by a suspended or removed member is refused by services that revalidate membership, and the rest are recorded", async () => {
    const { crmQueries, proposals, campaigns, library } = t.services;
    const { workspaceMembers } = await import("./db/schema");
    const { and, eq } = await import("drizzle-orm");
    // Remove one active member after their scope was minted.
    const stale = t.scope(t.a.workspaceId, t.users.removedA.id, "sales");
    // Members who authored records cannot be hard-deleted (RESTRICT foreign keys), so "removed" is modelled as suspended.
    await t.db.update(workspaceMembers).set({ status: "suspended" }).where(and(eq(workspaceMembers.userId, t.users.removedA.id), eq(workspaceMembers.workspaceId, t.a.workspaceId)));
    const probes = {
      proposals_read: await run(() => proposals.getProposal(stale, t.a.proposalId)),
      proposals_write: await run(() => proposals.createProposal(stale, { ...input(), leadId: t.a.leadId })),
      campaigns_write: await run(() => campaigns.createCampaign(stale, { name: "Stale campaign", dailyRecipientCap: 10, requestKey: randomUUID() })),
      crm_read: await run(() => crmQueries.getCrmLead(stale, t.a.leadId)),
      kits_read: await run(() => library.listCapabilityKits(stale)),
      suspended_proposals_read: await run(() => proposals.getProposal(t.scopes.suspendedA, t.a.proposalId)),
    };
    observe("stale-scope", Object.fromEntries(Object.entries(probes).map(([key, value]) => [key, value.ok ? (value.value && (Array.isArray(value.value) ? value.value.length : true) ? "SERVED" : "empty/null") : value.name])));
    // The services that document membership revalidation must refuse a removed or suspended member.
    expect(probes.proposals_read.ok ? probes.proposals_read.value : null).toBeNull();
    expect(probes.proposals_write.ok).toBe(false);
    expect(probes.campaigns_write.ok).toBe(false);
    expect(probes.suspended_proposals_read.ok ? probes.suspended_proposals_read.value : null).toBeNull();
  });
});

describe("public token boundaries", () => {
  it("a share link serves exactly its own approved pack, and any variation of the token is refused", async () => {
    const { packs } = t.services;
    const own = await packs.resolveShareDownload(t.a.shareToken, { ipHash: null });
    expect(own.ok).toBe(true);
    if (own.ok) {
      expect(own.filename).not.toContain("BETA");
      expect(Buffer.from(own.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    }
    const theirs = await packs.resolveShareDownload(t.b.shareToken, { ipHash: null });
    expect(theirs.ok).toBe(true);
    if (own.ok && theirs.ok) expect(Buffer.from(own.bytes).equals(Buffer.from(theirs.bytes)), "each token serves its own pack, never the other tenant's bytes").toBe(false);
    const variants = [
      `${t.a.shareToken.slice(0, -1)}${t.a.shareToken.endsWith("A") ? "B" : "A"}`,
      t.a.shareToken.toUpperCase(), t.a.shareToken.slice(1), `${t.a.shareToken}x`, "", "short", randomUUID(), `../${t.b.shareToken}`,
    ];
    for (const token of variants) expect((await packs.resolveShareDownload(token, { ipHash: null })).ok, `variant ${token.slice(0, 8)}…`).toBe(false);
    for (const garbage of [null, undefined, 42, {}, [t.a.shareToken]]) expect((await packs.resolveShareDownload(garbage, { ipHash: null })).ok).toBe(false);
  });

  it("revoked, expired and exhausted links stop working, and revoking another tenant's link has no effect", async () => {
    const { packs } = t.services;
    const { kitShareLinks } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    // A foreign revoke attempt must not disturb B's link.
    await denied("revoke foreign link", () => packs.revokeKitShareLink(t.scopes.alice, t.b.shareLinkId));
    expect((await packs.resolveShareDownload(t.b.shareToken, { ipHash: null })).ok).toBe(true);

    const own = await freshApprovedPack("link-lifecycle");
    const limited = await packs.createKitShareLink(t.scopes.alice, { packId: own, days: 3, maxDownloads: 1 });
    expect((await packs.resolveShareDownload(limited.token, { ipHash: null })).ok).toBe(true);
    expect((await packs.resolveShareDownload(limited.token, { ipHash: null })).ok, "the download limit must hold").toBe(false);

    const expiring = await packs.createKitShareLink(t.scopes.alice, { packId: own, days: 3 });
    // The table requires expires_at > created_at, so age the whole link instead of only moving its expiry back.
    await t.db.update(kitShareLinks).set({ createdAt: new Date(Date.now() - 2 * 86_400_000), expiresAt: new Date(Date.now() - 86_400_000) }).where(eq(kitShareLinks.id, expiring.linkId));
    expect((await packs.resolveShareDownload(expiring.token, { ipHash: null })).ok, "an expired link must be refused").toBe(false);

    const revoked = await packs.createKitShareLink(t.scopes.alice, { packId: own, days: 3 });
    await packs.revokeKitShareLink(t.scopes.alice, revoked.linkId);
    expect((await packs.resolveShareDownload(revoked.token, { ipHash: null })).ok, "a revoked link must be refused").toBe(false);
  });

  it("editing an approved pack revokes its links (content changed after sharing)", async () => {
    const { packs } = t.services;
    const own = await freshApprovedPack("edit-revokes");
    const link = await packs.createKitShareLink(t.scopes.alice, { packId: own, days: 3 });
    expect((await packs.resolveShareDownload(link.token, { ipHash: null })).ok, "control: the link works before the edit").toBe(true);
    const current = (await packs.getKitPack(t.scopes.alice, own))!.pack;
    await packs.updateKitPack(t.scopes.alice, { packId: own, expectedUpdatedAt: current.updatedAt, title: "Changed after sharing" });
    expect((await packs.resolveShareDownload(link.token, { ipHash: null })).ok).toBe(false);
  });

  it("forged or malformed unsubscribe tokens change nothing in either workspace", async () => {
    const { consumeUnsubscribeToken, unsubscribeTokenForMessage } = await import("./campaigns/delivery");
    const beforeA = await t.snapshot(t.a.workspaceId);
    const beforeB = await t.snapshot(t.b.workspaceId);
    const forged = unsubscribeTokenForMessage(randomUUID(), "a-secret-the-attacker-guessed-0123456789");
    for (const token of [forged, "garbage", "", "../etc/passwd", "A".repeat(500)]) {
      const outcome = await run(() => consumeUnsubscribeToken(token));
      observe("unsubscribe-token", { token: token.slice(0, 6), outcome: outcome.ok ? JSON.stringify(outcome.value).slice(0, 60) : outcome.name });
    }
    expect(await t.snapshot(t.a.workspaceId)).toEqual(beforeA);
    expect(await t.snapshot(t.b.workspaceId)).toEqual(beforeB);
  });
});

describe("database integrity", () => {
  async function sqlState(fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
      return "ACCEPTED";
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause;
      return cause?.code ?? (error as { code?: string }).code ?? "error";
    }
  }

  it("rejects cross-workspace parent links at the database level (composite foreign keys, not mere existence)", async () => {
    const { leads, contacts, crmTasks, kitPacks, websites } = await import("./db/schema");
    const before = await t.snapshot(t.a.workspaceId);
    const attempts: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
      ["leads.company_id -> other workspace's company", () => t.db.insert(leads).values({ workspaceId: t.a.workspaceId, companyId: t.b.companyId, title: "Cross" })],
      ["contacts.company_id -> other workspace's company", () => t.db.insert(contacts).values({ workspaceId: t.a.workspaceId, companyId: t.b.companyId, firstName: "Cross", email: "cross@example.test", normalizedEmail: "cross@example.test", sourceLabel: "x", observedAt: new Date(), createdByUserId: t.users.alice.id })],
      ["crm_tasks.lead_id -> other workspace's lead", () => t.db.insert(crmTasks).values({ workspaceId: t.a.workspaceId, leadId: t.b.leadId, title: "Cross", createdByUserId: t.users.alice.id })],
      ["kit_packs.kit_id -> other workspace's kit", () => t.db.insert(kitPacks).values({ workspaceId: t.a.workspaceId, kitId: t.b.kitId, kitVersion: 1, templateKey: "senior_developer_application", title: "Cross", recipientName: "Sam", message: "m", createdByUserId: t.users.alice.id })],
      ["websites.company_id -> other workspace's company", () => t.db.insert(websites).values({ workspaceId: t.a.workspaceId, companyId: t.b.companyId, url: "https://cross.example.test", normalizedOrigin: "https://cross.example.test" })],
    ];
    for (const [label, attempt] of attempts) {
      const code = await sqlState(attempt);
      observe(`fk:${label}`, { sqlstate: code });
      expect(code, label).toBe("23503");
    }
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
  });

  it("requires a workspace identifier on every tenant table", async () => {
    const { sql } = await import("drizzle-orm");
    const rows = await t.db.execute<{ table_name: string; is_nullable: string }>(
      sql`select table_name, is_nullable from information_schema.columns where table_schema = 'public' and column_name = 'workspace_id'`,
    );
    const nullable = rows.rows.filter((row) => row.is_nullable === "YES").map((row) => row.table_name);
    observe("workspace_id.coverage", { tenantTables: rows.rows.length, nullable });
    expect(nullable, "workspace_id must be NOT NULL wherever it exists").toEqual([]);
    const { companies } = await import("./db/schema");
    expect(await sqlState(async () => { await t.db.insert(companies).values({ name: "Orphan", dedupeKey: "orphan" } as never); })).toBe("23502");
  });

  it("lists every foreign key between tenant tables that does not include workspace_id (isolation that rests on application code)", async () => {
    const { sql } = await import("drizzle-orm");
    // A relationship is (child table, parent table, the referencing columns other than workspace_id). It is workspace-scoped
    // only if at least one foreign key for that relationship includes workspace_id; a plain single-column key beside a
    // composite one does not make the relationship unscoped.
    const rows = await t.db.execute<{ child: string; parent: string; columns: string; scoped: boolean }>(sql`
      with fks as (
        select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
               (select string_agg(a.attname, ',' order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any(c.conkey) and a.attname <> 'workspace_id') as columns,
               exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any(c.conkey) and a.attname = 'workspace_id') as scoped
        from pg_constraint c
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace
          and exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'workspace_id' and not a.attisdropped)
          and exists (select 1 from pg_attribute a where a.attrelid = c.confrelid and a.attname = 'workspace_id' and not a.attisdropped))
      select child, parent, columns, bool_or(scoped) as scoped from fks where columns is not null group by child, parent, columns order by 1, 2, 3`);
    // Exempt only after a dynamic proof (next test): opportunity_evidence.audit_id is also constrained by two composite keys
    // (workspace_id, audit_id, opportunity_id/finding_id) that reference workspace-scoped parents.
    const transitivelyEnforced = new Set(["opportunity_evidence(audit_id) -> website_audits"]);
    const unscoped = rows.rows.filter((row) => !row.scoped).map((row) => `${row.child}(${row.columns}) -> ${row.parent}`).filter((key) => !transitivelyEnforced.has(key));
    observe("fk.unscoped-between-tenant-tables", { relationships: rows.rows.length, unscoped, transitivelyEnforced: [...transitivelyEnforced] });
    expect(unscoped, "a foreign key between two workspace-owned tables must carry workspace_id").toEqual([]);
  });

  it("proves the two single-column relationships dynamically: which one the database actually protects", async () => {
    const { auditFindings, companySources, opportunityEvidence, opportunities } = await import("./db/schema");
    const { and, eq } = await import("drizzle-orm");
    const [opportunityA] = await t.db.select().from(opportunities).where(eq(opportunities.workspaceId, t.a.workspaceId)).limit(1);
    const [findingA] = await t.db.select().from(auditFindings).where(and(eq(auditFindings.workspaceId, t.a.workspaceId), eq(auditFindings.auditId, opportunityA!.auditId!))).limit(1);
    // Evidence in A that names B's audit: refused through the composite keys, so the single-column key is not load-bearing.
    const evidence = await sqlState(async () => { await t.db.insert(opportunityEvidence).values({ workspaceId: t.a.workspaceId, auditId: t.b.auditId, opportunityId: opportunityA!.id, findingId: findingA!.id }); });
    observe("fk.opportunity_evidence.cross-audit", { sqlstate: evidence });
    expect(evidence, "opportunity_evidence must not link A's records to B's audit").toBe("23503");
    // A source row in A pointing at B's company: only a plain company_id key exists, so this is the application's job to prevent.
    const before = await t.snapshot(t.a.workspaceId);
    const source = await sqlState(async () => { await t.db.insert(companySources).values({ workspaceId: t.a.workspaceId, companyId: t.b.companyId, provider: "fixture", sourceKey: "iso:cross-tenant-source", observedAt: new Date() }); });
    observe("fk.company_sources.cross-company", { sqlstate: source });
    await t.db.delete(companySources).where(eq(companySources.sourceKey, "iso:cross-tenant-source"));
    expect(source, "company_sources must not link A's workspace to B's company").toBe("23503");
    expect(await t.snapshot(t.a.workspaceId)).toEqual(before);
  });

  it("rolls back a failed multi-step write completely", async () => {
    const { packs } = t.services;
    const before = await t.snapshot(t.a.workspaceId);
    const outcome = await run(() => packs.createKitPack(t.scopes.alice, { kitId: t.a.kitId, templateKey: "senior_developer_application", title: "Half built", recipientName: "Sam", caseStudyIds: [t.b.caseStudyId], assetIds: [t.a.assetId] }));
    expect(outcome.ok).toBe(false);
    expect(await t.snapshot(t.a.workspaceId), "a pack that fails validation must leave no pack, link or audit row behind").toEqual(before);
  });

  it("serialises concurrent duplicate writes (idempotent lead creation, single-use invitation)", async () => {
    const { crm } = t.services;
    const { createWorkspaceInvitation, acceptWorkspaceInvitation } = await import("./workspaces/mutations");
    const { companies, leads, workspaceMembers } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    const [company] = await t.db.insert(companies).values({ workspaceId: t.a.workspaceId, name: "Concurrent Co", dedupeKey: "iso:concurrent" }).returning();
    const results = await Promise.all(Array.from({ length: 5 }, () => run(() => crm.createCrmLead(t.scopes.alice, { companyId: company!.id, title: "Concurrent" }))));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await t.db.select().from(leads).where(eq(leads.companyId, company!.id))).toHaveLength(1);
    const invite = await createWorkspaceInvitation(t.scopes.alice, { email: "race@example.test", role: "viewer" });
    const token = (invite as { token?: string; inviteToken?: string }).token ?? (invite as { inviteToken?: string }).inviteToken!;
    const race = await Promise.all([1, 2, 3].map(() => run(() => acceptWorkspaceInvitation({ token, userId: t.users.outsider.id, email: "race@example.test" }))));
    const accepted = race.filter((r) => r.ok && r.value !== null);
    expect(accepted.length, "a single-use invitation must be consumed exactly once").toBe(1);
    expect(await t.db.select().from(workspaceMembers).where(eq(workspaceMembers.userId, t.users.outsider.id))).toHaveLength(1);
    observe("concurrency", { fidelity: "PGlite serialises on one connection; true parallel interleaving is not exercised" });
  });
});
