// Shared fixture for the tenant-isolation regression suite.
//
// Everything here is fictional and in-memory: PGlite applies the real generated migrations, every address is on
// example.test, and no network, email provider, AI provider or crawler is reachable from these helpers.
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { PDFDocument } from "pdf-lib";
import { vi } from "vitest";
import { createWorkspaceScope, type WorkspaceRole } from "@/modules/workspaces/scope";
import {
  auditFindings, companies, opportunities, savedSearches, users, websiteAudits, websites, workspaceMembers, workspaces,
} from "@/server/db/schema";

export type TenantTag = "alpha" | "beta";

/** Distinct, greppable markers. A response that contains the other tenant's marker leaked that tenant's content. */
export const MARKER = { alpha: "ALPHA-CONFIDENTIAL", beta: "BETA-CONFIDENTIAL" } as const;

export async function pdfBytes(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([300, 300]);
  return document.save({ useObjectStreams: false });
}

type Seeded = Readonly<{
  workspaceId: string;
  companyId: string;
  auditId: string;
  opportunityId: string;
  leadId: string;
  contactId: string;
  taskId: string;
  proposalId: string;
  caseStudyId: string;
  assetId: string;
  kitId: string;
  packId: string;
  shareToken: string;
  shareLinkId: string;
  campaignId: string;
  templateId: string;
  savedSearchId: string;
}>;

export async function buildTenants() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: "drizzle" });

  const person = (label: string, extra: Partial<typeof users.$inferInsert> = {}) => ({
    email: `${label}@example.test`, name: `${label} fixture`, accountStatus: "approved" as const, emailVerified: new Date(), ...extra,
  });
  const [alice, bob, viewerA, suspendedA, removedA, platformAdmin, outsider] = await db.insert(users).values([
    person("alice"), person("bob"), person("viewer-a"), person("suspended-a"), person("removed-a"),
    person("platform-admin", { isPlatformAdmin: true }), person("no-membership"),
  ]).returning();
  const [wsA, wsB] = await db.insert(workspaces).values([
    { name: "Alpha Studio", slug: "iso-alpha", currency: "ZAR" }, { name: "Beta Studio", slug: "iso-beta", currency: "ZAR" },
  ]).returning();
  if (!alice || !bob || !viewerA || !suspendedA || !removedA || !platformAdmin || !outsider || !wsA || !wsB) throw new Error("tenant fixtures were not created");
  const now = new Date();
  await db.insert(workspaceMembers).values([
    { workspaceId: wsA.id, userId: alice.id, role: "owner", status: "active", joinedAt: now },
    { workspaceId: wsB.id, userId: bob.id, role: "owner", status: "active", joinedAt: now },
    { workspaceId: wsA.id, userId: viewerA.id, role: "viewer", status: "active", joinedAt: now },
    { workspaceId: wsA.id, userId: suspendedA.id, role: "sales", status: "suspended", joinedAt: now },
    { workspaceId: wsA.id, userId: removedA.id, role: "sales", status: "active", joinedAt: now },
  ]);

  vi.doMock("@/server/db", () => ({ getDatabase: () => db }));
  const crm = await import("@/server/crm/service");
  const crmQueries = await import("@/server/crm/queries");
  const proposals = await import("@/server/proposals/service");
  const library = await import("@/server/kits/library");
  const packs = await import("@/server/kits/packs");
  const campaigns = await import("@/server/campaigns/service");

  const scope = (workspaceId: string, userId: string, role: WorkspaceRole) => createWorkspaceScope({ workspaceId, userId, role });
  const scopes = {
    alice: scope(wsA.id, alice.id, "owner"),
    bob: scope(wsB.id, bob.id, "owner"),
    viewerA: scope(wsA.id, viewerA.id, "viewer"),
    suspendedA: scope(wsA.id, suspendedA.id, "sales"),
    removedA: scope(wsA.id, removedA.id, "sales"),
  };

  async function seed(tag: TenantTag, workspaceId: string, owner: Readonly<{ id: string }>): Promise<Seeded> {
    const marker = MARKER[tag];
    const ownerScope = scope(workspaceId, owner.id, "owner");
    const [company] = await db.insert(companies).values({ workspaceId, name: `${marker} Company`, dedupeKey: `iso:${tag}`, industry: "Creative", website: `https://${tag}.example.test` }).returning();
    const [website] = await db.insert(websites).values({ workspaceId, companyId: company!.id, url: `https://${tag}.example.test`, normalizedOrigin: `https://${tag}.example.test` }).returning();
    const observedAt = new Date("2026-11-09T10:00:00Z");
    const [audit] = await db.insert(websiteAudits).values({ workspaceId, websiteId: website!.id, requestedByUserId: owner.id, authorizationBasis: "isolation fixture", status: "completed", score: 55, completedAt: observedAt }).returning();
    await db.insert(auditFindings).values({ workspaceId, auditId: audit!.id, category: "accessibility", code: "missing-label", severity: "high", title: `${marker} finding`, summary: `${marker} summary`, evidence: `${marker} evidence`, sourceUrl: `https://${tag}.example.test/contact`, confidence: "high", scoreImpact: 10, observedAt });
    const [opportunity] = await db.insert(opportunities).values({ workspaceId, companyId: company!.id, auditId: audit!.id, type: "accessibility_remediation", title: `${marker} opportunity`, summary: "Fixture summary.", businessImpact: "Fixture impact.", recommendedSolution: "Fixture solution.", estimatedValueMinMinor: 15_000, estimatedValueMaxMinor: 25_000, currency: "ZAR", confidence: "high" }).returning();
    const lead = await crm.createCrmLead(ownerScope, { companyId: company!.id, title: `${marker} lead` });
    const contact = await crm.addCrmContact(ownerScope, { leadId: lead.leadId, firstName: marker, email: `${tag}-contact@example.test`, sourceKind: "user_supplied", sourceLabel: "Client referral", confidence: "medium" });
    await crm.addCrmNote(ownerScope, { leadId: lead.leadId, body: `${marker} note body` });
    const task = await crm.addCrmTask(ownerScope, { leadId: lead.leadId, title: `${marker} task`, assignedToUserId: owner.id });
    const proposalId = await proposals.createProposal(ownerScope, {
      leadId: lead.leadId, requestKey: randomUUID(), title: `${marker} proposal`, summary: "Review", scope: "Build", deliverables: "Website", assumptions: "None", exclusions: "Hosting", timeline: "4 weeks", discountMinor: 0,
      items: [{ description: "Implementation", quantity: 1, unitAmountMinor: 10_000 }],
    });
    const study = await library.createCaseStudy(ownerScope, { projectName: `${marker} project`, problem: "A problem.", solution: "A solution.", techStack: ["TypeScript"], developmentStatus: "prototype", results: "Cut triage time.", resultsVerified: true });
    const asset = await library.uploadKitAsset(ownerScope, { title: `${marker} document`, filename: `${tag}.pdf`, bytes: await pdfBytes() });
    const kit = await library.createCapabilityKit(ownerScope, { name: `${marker} kit`, content: { profile: { displayName: `${marker} Person`, headline: "Engineer" }, introduction: `${marker} introduction`, featuredCaseStudyIds: [study.caseStudyId] } });
    const pack = await packs.createKitPack(ownerScope, { kitId: kit.kitId, templateKey: "senior_developer_application", title: `${marker} pack`, recipientName: "Sam Recruiter", caseStudyIds: [study.caseStudyId], assetIds: [asset.assetId] });
    await packs.approveKitPack(ownerScope, pack.packId);
    const link = await packs.createKitShareLink(ownerScope, { packId: pack.packId, days: 3 });
    const campaignId = await campaigns.createCampaign(ownerScope, { name: `${marker} campaign`, dailyRecipientCap: 10, requestKey: randomUUID() });
    const templateId = await campaigns.createCampaignTemplate(ownerScope, { name: `${marker} template`, subject: "Proposed conversation", body: "Would you be open to reviewing the recorded findings?" });
    const [savedSearch] = await db.insert(savedSearches).values({ workspaceId, createdByUserId: owner.id, name: `${marker} search`, filters: { q: marker } }).returning();
    return {
      workspaceId, companyId: company!.id, auditId: audit!.id, opportunityId: opportunity!.id, leadId: lead.leadId, contactId: contact.id, taskId: task.id,
      proposalId, caseStudyId: study.caseStudyId, assetId: asset.assetId, kitId: kit.kitId, packId: pack.packId,
      shareToken: link.token, shareLinkId: link.linkId, campaignId, templateId, savedSearchId: savedSearch!.id,
    };
  }

  const a = await seed("alpha", wsA.id, alice);
  const b = await seed("beta", wsB.id, bob);

  /**
   * Row-level fingerprint of everything one workspace owns: for every table with a workspace_id column, the row count and an
   * md5 over the rows' text. A denied cross-tenant operation must leave the victim's fingerprint byte-identical.
   */
  async function snapshot(workspaceId: string): Promise<Record<string, string>> {
    const tables = await db.execute<{ table_name: string }>(sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'workspace_id' order by table_name`);
    const out: Record<string, string> = {};
    for (const { table_name: name } of tables.rows) {
      const result = await db.execute<{ n: number; h: string }>(sql.raw(
        `select count(*)::int as n, coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as h from "${name.replaceAll('"', "")}" t where workspace_id::text = '${workspaceId.replaceAll("'", "")}'`,
      ));
      const row = result.rows[0];
      out[name] = `${row?.n ?? 0}:${row?.h ?? ""}`;
    }
    const ws = await db.execute<{ h: string }>(sql`select md5(w::text) as h from workspaces w where id = ${workspaceId}::uuid`);
    out["workspaces"] = ws.rows[0]?.h ?? "";
    return out;
  }

  return {
    client, db, snapshot, scope, scopes, a, b,
    users: { alice, bob, viewerA, suspendedA, removedA, platformAdmin, outsider },
    workspaces: { a: wsA, b: wsB },
    services: { crm, crmQueries, proposals, library, packs, campaigns },
  };
}

export type Tenants = Awaited<ReturnType<typeof buildTenants>>;
