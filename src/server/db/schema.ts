import { sql } from "drizzle-orm";
import type { SalesDraft, SalesEvidence } from "@/modules/ai/sales";
import type { KitContent } from "@/modules/kits/content";
import type { ProposalSnapshot } from "@/modules/proposals/validation";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const workspaceRole = pgEnum("workspace_role", [
  "owner",
  "admin",
  "sales",
  "developer",
  "viewer",
]);
export const accountStatus = pgEnum("account_status", ["pending", "approved", "rejected", "suspended"]);
export const workspaceStatus = pgEnum("workspace_status", ["active", "suspended", "deleting"]);
export const membershipStatus = pgEnum("membership_status", ["invited", "active", "suspended"]);
export const invitationStatus = pgEnum("invitation_status", ["pending", "accepted", "revoked", "expired"]);
export const dataConfidence = pgEnum("data_confidence", ["high", "medium", "low"]);
export const factKind = pgEnum("fact_kind", ["observed", "user_supplied", "inferred", "unknown"]);
export const discoveryRunStatus = pgEnum("discovery_run_status", ["running", "completed", "failed"]);
export const websiteAuditStatus = pgEnum("website_audit_status", ["queued", "running", "completed", "partial", "failed", "blocked"]);
export const auditJobStatus = pgEnum("audit_job_status", ["queued", "running", "completed", "failed"]);
export const auditPageStatus = pgEnum("audit_page_status", ["completed", "failed", "blocked"]);
export const auditFindingSeverity = pgEnum("audit_finding_severity", ["info", "low", "medium", "high"]);
export const auditFindingCategory = pgEnum("audit_finding_category", ["seo", "accessibility", "performance", "security", "mobile", "content", "technology"]);
export const leadPriority = pgEnum("lead_priority", ["low", "possible", "good", "high", "priority"]);
export const opportunityType = pgEnum("opportunity_type", [
  "website_improvement",
  "accessibility_remediation",
  "seo_improvement",
  "security_hardening",
  "performance_optimization",
  "mobile_experience",
]);
export const leadStatus = pgEnum("lead_status", ["new", "qualified", "unqualified", "converted", "archived"]);
export const dealStage = pgEnum("deal_stage", ["identified", "contacted", "discovery", "proposal", "negotiation", "won", "lost"]);
export const crmActivityType = pgEnum("crm_activity_type", [
  "lead_created",
  "stage_changed",
  "note_added",
  "contact_added",
  "task_created",
  "task_completed",
  "contact_suppressed",
  "lead_updated",
]);
export const crmTaskStatus = pgEnum("crm_task_status", ["open", "completed", "cancelled"]);
export const contactChannel = pgEnum("contact_channel", ["email", "phone"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: timestamp("email_verified", { withTimezone: true }),
    image: text("image"),
    passwordHash: text("password_hash"),
    authVersion: integer("auth_version").default(0).notNull(),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    accountStatus: accountStatus("account_status").default("pending").notNull(),
    isPlatformAdmin: boolean("is_platform_admin").default(false).notNull(),
    jobTitle: text("job_title"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    check("users_auth_version_check", sql`${table.authVersion} >= 0`),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
    index("accounts_user_id_idx").on(table.userId),
  ],
);

export const websites = pgTable(
  "websites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    normalizedOrigin: text("normalized_origin").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("websites_workspace_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("websites_workspace_origin_unique").on(table.workspaceId, table.normalizedOrigin),
    index("websites_workspace_company_idx").on(table.workspaceId, table.companyId),
    foreignKey({
      columns: [table.workspaceId, table.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
      name: "websites_workspace_company_fk",
    }).onDelete("cascade"),
  ],
);

export const websiteAudits = pgTable(
  "website_audits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    websiteId: uuid("website_id").notNull().references(() => websites.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    status: websiteAuditStatus("status").default("queued").notNull(),
    authorizationBasis: text("authorization_basis").notNull(),
    policyVersion: text("policy_version").default("single-page-v1").notNull(),
    scoringVersion: text("scoring_version").default("diagnostic-v1").notNull(),
    robotsAllowed: boolean("robots_allowed"),
    score: integer("score"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    unique("website_audits_workspace_id_unique").on(table.workspaceId, table.id),
    index("website_audits_workspace_status_idx").on(table.workspaceId, table.status, table.requestedAt),
    index("website_audits_workspace_website_idx").on(table.workspaceId, table.websiteId, table.requestedAt),
    foreignKey({
      columns: [table.workspaceId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.id],
      name: "website_audits_workspace_website_fk",
    }).onDelete("cascade"),
  ],
);

export const auditJobs = pgTable(
  "audit_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    status: auditJobStatus("status").default("queued").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    workerId: text("worker_id"),
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("audit_jobs_workspace_audit_unique").on(table.workspaceId, table.auditId),
    index("audit_jobs_status_run_after_idx").on(table.status, table.runAfter),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [websiteAudits.workspaceId, websiteAudits.id],
      name: "audit_jobs_workspace_audit_fk",
    }).onDelete("cascade"),
  ],
);

export const auditPages = pgTable(
  "audit_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    status: auditPageStatus("status").notNull(),
    httpStatus: integer("http_status"),
    contentType: text("content_type"),
    responseBytes: integer("response_bytes"),
    durationMs: integer("duration_ms"),
    title: text("title"),
    errorCode: text("error_code"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("audit_pages_workspace_id_unique").on(table.workspaceId, table.id),
    index("audit_pages_workspace_audit_idx").on(table.workspaceId, table.auditId),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [websiteAudits.workspaceId, websiteAudits.id],
      name: "audit_pages_workspace_audit_fk",
    }).onDelete("cascade"),
  ],
);

export const auditFindings = pgTable(
  "audit_findings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").references(() => auditPages.id, { onDelete: "cascade" }),
    category: auditFindingCategory("category").notNull(),
    code: text("code").notNull(),
    severity: auditFindingSeverity("severity").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    evidence: text("evidence").notNull(),
    sourceUrl: text("source_url").notNull(),
    confidence: dataConfidence("confidence").default("high").notNull(),
    scoreImpact: integer("score_impact").default(0).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("audit_findings_workspace_audit_id_unique").on(table.workspaceId, table.auditId, table.id),
    uniqueIndex("audit_findings_workspace_audit_code_unique").on(table.workspaceId, table.auditId, table.code),
    index("audit_findings_workspace_audit_idx").on(table.workspaceId, table.auditId, table.severity),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [websiteAudits.workspaceId, websiteAudits.id],
      name: "audit_findings_workspace_audit_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.pageId],
      foreignColumns: [auditPages.workspaceId, auditPages.id],
      name: "audit_findings_workspace_page_fk",
    }).onDelete("cascade"),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.identifier, table.token] })],
);

export const authRateLimitWindows = pgTable(
  "auth_rate_limit_windows",
  {
    kind: text("kind").notNull(),
    identifierHash: text("identifier_hash").notNull(),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").default(1).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.identifierHash, table.windowStartedAt] }),
    index("auth_rate_limit_windows_updated_idx").on(table.updatedAt),
    check("auth_rate_limit_windows_kind_check", sql`${table.kind} in ('login', 'login_ip', 'registration', 'registration_ip', 'verification', 'verification_ip', 'verification_complete', 'password_reset', 'password_reset_ip', 'password_reset_complete', 'password_setup', 'password_setup_ip', 'kit_share_ip')`),
    check("auth_rate_limit_windows_hash_check", sql`char_length(${table.identifierHash}) = 64`),
    check("auth_rate_limit_windows_attempts_check", sql`${table.attempts} >= 1`),
  ],
);

export const authActionTokens = pgTable(
  "auth_action_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("auth_action_tokens_hash_unique").on(table.tokenHash),
    index("auth_action_tokens_user_purpose_idx").on(table.userId, table.purpose, table.createdAt),
    check("auth_action_tokens_purpose_check", sql`${table.purpose} in ('email_verification', 'password_reset')`),
    check("auth_action_tokens_hash_check", sql`char_length(${table.tokenHash}) = 64`),
    check("auth_action_tokens_expiry_check", sql`${table.expiresAt} > ${table.createdAt}`),
  ],
);

export const authSecurityEvents = pgTable(
  "auth_security_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    outcome: text("outcome").notNull(),
    identifierHash: text("identifier_hash"),
    ipHash: text("ip_hash"),
    metadata: jsonb("metadata").$type<Record<string, string | number | boolean | null>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("auth_security_events_user_created_idx").on(table.userId, table.createdAt),
    index("auth_security_events_type_created_idx").on(table.eventType, table.createdAt),
    check("auth_security_events_identifier_hash_check", sql`${table.identifierHash} is null or char_length(${table.identifierHash}) = 64`),
    check("auth_security_events_ip_hash_check", sql`${table.ipHash} is null or char_length(${table.ipHash}) = 64`),
  ],
);

export const accountApprovalAudits = pgTable(
  "account_approval_audits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    targetUserId: uuid("target_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    previousStatus: accountStatus("previous_status").notNull(),
    nextStatus: accountStatus("next_status").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("account_approval_audits_target_created_idx").on(table.targetUserId, table.createdAt),
    index("account_approval_audits_actor_created_idx").on(table.actorUserId, table.createdAt),
    check("account_approval_audits_action_check", sql`${table.action} in ('approve', 'reject', 'suspend', 'reactivate')`),
  ],
);

export const accountNotificationEvents = pgTable(
  "account_notification_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetUserId: uuid("target_user_id").references(() => users.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    audience: text("audience").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("account_notification_events_target_created_idx").on(table.targetUserId, table.createdAt),
    index("account_notification_events_audience_read_idx").on(table.audience, table.readAt, table.createdAt),
    check("account_notification_events_type_check", sql`${table.eventType} in ('registration_pending', 'account_approved', 'account_rejected', 'account_suspended', 'account_reactivated')`),
    check("account_notification_events_audience_check", sql`${table.audience} in ('platform_admin', 'user')`),
  ],
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    status: workspaceStatus("status").default("active").notNull(),
    timezone: text("timezone").default("Africa/Johannesburg").notNull(),
    currency: text("currency").default("ZAR").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("workspaces_slug_unique").on(table.slug)],
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: workspaceRole("role").default("viewer").notNull(),
    status: invitationStatus("status").default("pending").notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedByUserId: uuid("invited_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workspace_invitations_token_hash_unique").on(table.tokenHash),
    index("workspace_invitations_workspace_status_idx").on(table.workspaceId, table.status),
    index("workspace_invitations_email_status_idx").on(table.email, table.status),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").default("").notNull(),
    startingPriceMinor: integer("starting_price_minor"),
    averagePriceMinor: integer("average_price_minor"),
    deliveryTimeDays: integer("delivery_time_days"),
    features: jsonb("features").$type<string[]>().default([]).notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("services_workspace_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("services_workspace_slug_unique").on(table.workspaceId, table.slug),
    index("services_workspace_active_idx").on(table.workspaceId, table.active),
  ],
);

export const idealCustomerProfiles = pgTable(
  "ideal_customer_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").default("Primary ICP").notNull(),
    countries: jsonb("countries").$type<string[]>().default(["ZA"]).notNull(),
    provinces: jsonb("provinces").$type<string[]>().default([]).notNull(),
    cities: jsonb("cities").$type<string[]>().default([]).notNull(),
    industries: jsonb("industries").$type<string[]>().default([]).notNull(),
    companySizes: jsonb("company_sizes").$type<string[]>().default([]).notNull(),
    opportunityTypes: jsonb("opportunity_types").$type<string[]>().default([]).notNull(),
    excludedIndustries: jsonb("excluded_industries").$type<string[]>().default([]).notNull(),
    minimumBudgetMinor: integer("minimum_budget_minor"),
    maximumBudgetMinor: integer("maximum_budget_minor"),
    currency: text("currency").default("ZAR").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("ideal_customer_profiles_workspace_name_unique").on(table.workspaceId, table.name),
  ],
);

export const onboardingProgress = pgTable("onboarding_progress", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  currentStep: integer("current_step").default(1).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: workspaceRole("role").default("viewer").notNull(),
    status: membershipStatus("status").default("invited").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index("workspace_members_user_status_idx").on(table.userId, table.status),
    index("workspace_members_workspace_role_idx").on(table.workspaceId, table.role),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    requestId: text("request_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("audit_logs_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("audit_logs_workspace_target_idx").on(table.workspaceId, table.targetType, table.targetId),
  ],
);

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    description: text("description"),
    industry: text("industry"),
    employeeEstimate: integer("employee_estimate"),
    address: text("address"),
    city: text("city"),
    province: text("province"),
    postalCode: text("postal_code"),
    countryCode: text("country_code").default("ZA").notNull(),
    website: text("website"),
    domain: text("domain"),
    phone: text("phone"),
    email: text("email"),
    whatsapp: text("whatsapp"),
    facebookUrl: text("facebook_url"),
    instagramUrl: text("instagram_url"),
    linkedinUrl: text("linkedin_url"),
    googleMapsUrl: text("google_maps_url"),
    ratingHundredths: integer("rating_hundredths"),
    reviewCount: integer("review_count"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("companies_workspace_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("companies_workspace_dedupe_unique").on(table.workspaceId, table.dedupeKey),
    index("companies_workspace_name_idx").on(table.workspaceId, table.name),
    index("companies_workspace_location_idx").on(table.workspaceId, table.province, table.city),
    index("companies_workspace_industry_idx").on(table.workspaceId, table.industry),
  ],
);

export const leadScores = pgTable(
  "lead_scores",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    totalScore: integer("total_score").notNull(),
    priority: leadPriority("priority").notNull(),
    components: jsonb("components").$type<Array<{
      key: string;
      label: string;
      points: number;
      maxPoints: number;
      reason: string;
      evidenceFindingIds: string[];
    }>>().default([]).notNull(),
    scoringVersion: text("scoring_version").default("lead-v1").notNull(),
    isCurrent: boolean("is_current").default(true).notNull(),
    sourceCompletedAt: timestamp("source_completed_at", { withTimezone: true }).notNull(),
    calculatedAt: timestamp("calculated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("lead_scores_workspace_audit_version_unique").on(table.workspaceId, table.auditId, table.scoringVersion),
    uniqueIndex("lead_scores_workspace_company_current_unique").on(table.workspaceId, table.companyId).where(sql`${table.isCurrent} = true`),
    index("lead_scores_workspace_priority_idx").on(table.workspaceId, table.priority, table.totalScore, table.calculatedAt),
    index("lead_scores_workspace_company_idx").on(table.workspaceId, table.companyId, table.calculatedAt),
    check("lead_scores_total_score_check", sql`${table.totalScore} between 0 and 100`),
    foreignKey({
      columns: [table.workspaceId, table.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
      name: "lead_scores_workspace_company_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [websiteAudits.workspaceId, websiteAudits.id],
      name: "lead_scores_workspace_audit_fk",
    }).onDelete("cascade"),
  ],
);

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id"),
    type: opportunityType("type").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    businessImpact: text("business_impact").notNull(),
    recommendedSolution: text("recommended_solution").notNull(),
    estimatedValueMinMinor: integer("estimated_value_min_minor"),
    estimatedValueMaxMinor: integer("estimated_value_max_minor"),
    currency: text("currency"),
    confidence: dataConfidence("confidence").default("medium").notNull(),
    generationVersion: text("generation_version").default("opportunity-v1").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("opportunities_workspace_audit_id_unique").on(table.workspaceId, table.auditId, table.id),
    unique("opportunities_workspace_company_id_unique").on(table.workspaceId, table.companyId, table.id),
    uniqueIndex("opportunities_workspace_audit_type_version_unique").on(table.workspaceId, table.auditId, table.type, table.generationVersion),
    index("opportunities_workspace_company_idx").on(table.workspaceId, table.companyId, table.createdAt),
    index("opportunities_workspace_type_idx").on(table.workspaceId, table.type, table.createdAt),
    check("opportunities_value_min_check", sql`${table.estimatedValueMinMinor} is null or ${table.estimatedValueMinMinor} >= 0`),
    check("opportunities_value_max_check", sql`${table.estimatedValueMaxMinor} is null or ${table.estimatedValueMaxMinor} >= 0`),
    check("opportunities_value_range_check", sql`${table.estimatedValueMinMinor} is null or ${table.estimatedValueMaxMinor} is null or ${table.estimatedValueMinMinor} <= ${table.estimatedValueMaxMinor}`),
    check("opportunities_currency_check", sql`(${table.estimatedValueMinMinor} is null and ${table.estimatedValueMaxMinor} is null and ${table.currency} is null) or (${table.currency} is not null and (${table.estimatedValueMinMinor} is not null or ${table.estimatedValueMaxMinor} is not null))`),
    foreignKey({
      columns: [table.workspaceId, table.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
      name: "opportunities_workspace_company_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [websiteAudits.workspaceId, websiteAudits.id],
      name: "opportunities_workspace_audit_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.serviceId],
      foreignColumns: [services.workspaceId, services.id],
      name: "opportunities_workspace_service_fk",
    }).onDelete("restrict"),
  ],
);

export const opportunityEvidence = pgTable(
  "opportunity_evidence",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull().references(() => websiteAudits.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id").notNull(),
    findingId: uuid("finding_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.opportunityId, table.findingId] }),
    index("opportunity_evidence_workspace_audit_idx").on(table.workspaceId, table.auditId),
    foreignKey({
      columns: [table.workspaceId, table.auditId, table.opportunityId],
      foreignColumns: [opportunities.workspaceId, opportunities.auditId, opportunities.id],
      name: "opportunity_evidence_workspace_audit_opportunity_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.auditId, table.findingId],
      foreignColumns: [auditFindings.workspaceId, auditFindings.auditId, auditFindings.id],
      name: "opportunity_evidence_workspace_audit_finding_fk",
    }).onDelete("cascade"),
  ],
);

/** Workspace-owned, editable assignment of services to opportunity types (migration 0011). */
export const opportunityServiceMappings = pgTable(
  "opportunity_service_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    opportunityType: opportunityType("opportunity_type").notNull(),
    serviceId: uuid("service_id").notNull(),
    isPreferred: boolean("is_preferred").default(false).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("opportunity_service_mappings_workspace_type_service_unique").on(table.workspaceId, table.opportunityType, table.serviceId),
    uniqueIndex("opportunity_service_mappings_one_preferred_unique").on(table.workspaceId, table.opportunityType).where(sql`${table.isPreferred}`),
    index("opportunity_service_mappings_workspace_type_idx").on(table.workspaceId, table.opportunityType),
    foreignKey({
      columns: [table.workspaceId, table.serviceId],
      foreignColumns: [services.workspaceId, services.id],
      name: "opportunity_service_mappings_workspace_service_fk",
    }).onDelete("cascade"),
  ],
);

/**
 * Immutable snapshot of the service recommendations made when an opportunity was generated.
 * Names, preferred status, prices and currency are copied so historical reports stay readable if the
 * service is later renamed, repriced, deactivated or deleted (`service_id` is then set to null).
 */
export const opportunityServiceRecommendations = pgTable(
  "opportunity_service_recommendations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    opportunityId: uuid("opportunity_id").notNull(),
    serviceId: uuid("service_id"),
    serviceName: text("service_name").notNull(),
    isPreferred: boolean("is_preferred").default(false).notNull(),
    rank: integer("rank").notNull(),
    priceStatus: text("price_status").notNull(),
    startingPriceMinor: integer("starting_price_minor"),
    averagePriceMinor: integer("average_price_minor"),
    currency: text("currency"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("opportunity_service_recommendations_rank_unique").on(table.workspaceId, table.opportunityId, table.rank),
    unique("opportunity_service_recommendations_service_unique").on(table.workspaceId, table.opportunityId, table.serviceId),
    uniqueIndex("opportunity_service_recommendations_one_preferred_unique").on(table.workspaceId, table.opportunityId).where(sql`${table.isPreferred}`),
    index("opportunity_service_recommendations_workspace_opportunity_idx").on(table.workspaceId, table.opportunityId),
    check("opportunity_service_recommendations_rank_check", sql`${table.rank} >= 1`),
    check("opportunity_service_recommendations_status_check", sql`${table.priceStatus} in ('configured', 'not_configured', 'invalid')`),
    check("opportunity_service_recommendations_price_check", sql`(${table.startingPriceMinor} is null or ${table.startingPriceMinor} >= 0) and (${table.averagePriceMinor} is null or ${table.averagePriceMinor} >= 0) and (${table.startingPriceMinor} is null or ${table.averagePriceMinor} is null or ${table.startingPriceMinor} <= ${table.averagePriceMinor})`),
    check("opportunity_service_recommendations_price_state_check", sql`(${table.priceStatus} = 'configured' and ${table.currency} is not null and (${table.startingPriceMinor} is not null or ${table.averagePriceMinor} is not null)) or (${table.priceStatus} <> 'configured' and ${table.currency} is null and ${table.startingPriceMinor} is null and ${table.averagePriceMinor} is null)`),
    foreignKey({
      columns: [table.workspaceId, table.auditId, table.opportunityId],
      foreignColumns: [opportunities.workspaceId, opportunities.auditId, opportunities.id],
      name: "opportunity_service_recommendations_workspace_opportunity_fk",
    }).onDelete("cascade"),
    // Migration 0011 narrows this to ON DELETE SET NULL (service_id) so workspace_id is preserved.
    foreignKey({
      columns: [table.workspaceId, table.serviceId],
      foreignColumns: [services.workspaceId, services.id],
      name: "opportunity_service_recommendations_workspace_service_fk",
    }).onDelete("set null"),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    sourceOpportunityId: uuid("source_opportunity_id"),
    ownerUserId: uuid("owner_user_id"),
    status: leadStatus("status").default("new").notNull(),
    title: text("title").notNull(),
    qualificationReason: text("qualification_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("leads_workspace_id_unique").on(table.workspaceId, table.id),
    unique("leads_workspace_company_id_unique").on(table.workspaceId, table.companyId, table.id),
    uniqueIndex("leads_workspace_company_unique").on(table.workspaceId, table.companyId),
    index("leads_workspace_status_idx").on(table.workspaceId, table.status, table.updatedAt),
    foreignKey({
      columns: [table.workspaceId, table.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
      name: "leads_workspace_company_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.companyId, table.sourceOpportunityId],
      foreignColumns: [opportunities.workspaceId, opportunities.companyId, opportunities.id],
      name: "leads_workspace_company_opportunity_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.ownerUserId],
      foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId],
      name: "leads_workspace_owner_fk",
    }).onDelete("restrict"),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    roleTitle: text("role_title"),
    email: text("email"),
    normalizedEmail: text("normalized_email"),
    phone: text("phone"),
    normalizedPhone: text("normalized_phone"),
    sourceKind: factKind("source_kind").default("user_supplied").notNull(),
    sourceLabel: text("source_label").notNull(),
    sourceUrl: text("source_url"),
    confidence: dataConfidence("confidence").default("medium").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    doNotContact: boolean("do_not_contact").default(false).notNull(),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("contacts_workspace_id_unique").on(table.workspaceId, table.id),
    index("contacts_workspace_company_idx").on(table.workspaceId, table.companyId, table.createdAt),
    uniqueIndex("contacts_workspace_company_email_unique").on(table.workspaceId, table.companyId, table.normalizedEmail).where(sql`${table.normalizedEmail} is not null`),
    uniqueIndex("contacts_workspace_company_phone_unique").on(table.workspaceId, table.companyId, table.normalizedPhone).where(sql`${table.normalizedPhone} is not null`),
    check("contacts_contact_method_check", sql`${table.normalizedEmail} is not null or ${table.normalizedPhone} is not null`),
    foreignKey({
      columns: [table.workspaceId, table.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
      name: "contacts_workspace_company_fk",
    }).onDelete("cascade"),
  ],
);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    stage: dealStage("stage").default("identified").notNull(),
    valueMinor: integer("value_minor"),
    currency: text("currency").notNull(),
    expectedCloseAt: timestamp("expected_close_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    lostReason: text("lost_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("deals_workspace_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("deals_workspace_lead_unique").on(table.workspaceId, table.leadId),
    index("deals_workspace_stage_idx").on(table.workspaceId, table.stage, table.updatedAt),
    check("deals_value_check", sql`${table.valueMinor} is null or ${table.valueMinor} >= 0`),
    check("deals_currency_check", sql`char_length(${table.currency}) = 3`),
    foreignKey({
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
      name: "deals_workspace_lead_fk",
    }).onDelete("cascade"),
  ],
);

export const crmNotes = pgTable(
  "crm_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    authorUserId: uuid("author_user_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("crm_notes_workspace_lead_idx").on(table.workspaceId, table.leadId, table.createdAt),
    check("crm_notes_body_check", sql`char_length(${table.body}) between 1 and 2000`),
    foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "crm_notes_workspace_lead_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.workspaceId, table.authorUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "crm_notes_workspace_author_fk" }).onDelete("restrict"),
  ],
);

export const crmTasks = pgTable(
  "crm_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    assignedToUserId: uuid("assigned_to_user_id"),
    createdByUserId: uuid("created_by_user_id").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    status: crmTaskStatus("status").default("open").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("crm_tasks_workspace_id_unique").on(table.workspaceId, table.id),
    index("crm_tasks_workspace_status_due_idx").on(table.workspaceId, table.status, table.dueAt),
    index("crm_tasks_workspace_lead_idx").on(table.workspaceId, table.leadId, table.createdAt),
    check("crm_tasks_title_check", sql`char_length(${table.title}) between 1 and 160`),
    foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "crm_tasks_workspace_lead_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.workspaceId, table.assignedToUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "crm_tasks_workspace_assignee_fk" }).onDelete("restrict"),
    foreignKey({ columns: [table.workspaceId, table.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "crm_tasks_workspace_creator_fk" }).onDelete("restrict"),
  ],
);

export const crmActivities = pgTable(
  "crm_activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull(),
    contactId: uuid("contact_id"),
    actorUserId: uuid("actor_user_id").notNull(),
    type: crmActivityType("type").notNull(),
    summary: text("summary").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("crm_activities_workspace_occurred_idx").on(table.workspaceId, table.occurredAt),
    index("crm_activities_workspace_lead_idx").on(table.workspaceId, table.leadId, table.occurredAt),
    check("crm_activities_summary_check", sql`char_length(${table.summary}) between 1 and 500`),
    foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "crm_activities_workspace_lead_fk" }).onDelete("cascade"),
    foreignKey({ columns: [table.workspaceId, table.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "crm_activities_workspace_contact_fk" }).onDelete("restrict"),
    foreignKey({ columns: [table.workspaceId, table.actorUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "crm_activities_workspace_actor_fk" }).onDelete("restrict"),
  ],
);

export const suppressionEntries = pgTable(
  "suppression_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id"),
    channel: contactChannel("channel").notNull(),
    normalizedValue: text("normalized_value").notNull(),
    reason: text("reason").notNull(),
    source: text("source").default("member").notNull(),
    createdByUserId: uuid("created_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("suppression_entries_workspace_channel_value_unique").on(table.workspaceId, table.channel, table.normalizedValue),
    index("suppression_entries_workspace_contact_idx").on(table.workspaceId, table.contactId),
    check("suppression_entries_reason_check", sql`char_length(${table.reason}) between 2 and 500`),
    check("suppression_entries_source_check", sql`${table.source} in ('member', 'recipient_unsubscribe', 'provider_bounce', 'provider_complaint')`),
    foreignKey({ columns: [table.workspaceId, table.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "suppression_entries_workspace_contact_fk" }).onDelete("restrict"),
    foreignKey({ columns: [table.workspaceId, table.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "suppression_entries_workspace_creator_fk" }).onDelete("restrict"),
  ],
);

export const companySources = pgTable(
  "company_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    sourceKey: text("source_key").notNull(),
    externalId: text("external_id"),
    sourceUrl: text("source_url"),
    confidence: dataConfidence("confidence").default("medium").notNull(),
    kind: factKind("kind").default("user_supplied").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, string | number | null>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("company_sources_workspace_source_unique").on(table.workspaceId, table.sourceKey),
    index("company_sources_workspace_company_idx").on(table.workspaceId, table.companyId),
    index("company_sources_workspace_provider_idx").on(table.workspaceId, table.provider),
    // Tenant integrity (migration 0020): a source row can only describe a company of its own workspace.
    foreignKey({ columns: [table.workspaceId, table.companyId], foreignColumns: [companies.workspaceId, companies.id], name: "company_sources_workspace_company_fk" }).onDelete("cascade"),
  ],
);

export const discoveryRuns = pgTable(
  "discovery_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    status: discoveryRunStatus("status").default("running").notNull(),
    filters: jsonb("filters").$type<Record<string, string | number | boolean | null>>().default({}).notNull(),
    resultCount: integer("result_count").default(0).notNull(),
    errorCode: text("error_code"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("discovery_runs_workspace_started_idx").on(table.workspaceId, table.startedAt)],
);

export const savedSearches = pgTable(
  "saved_searches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    filters: jsonb("filters").$type<{ q?: string; industry?: string; city?: string; province?: string }>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("saved_searches_workspace_name_unique").on(table.workspaceId, table.name),
    index("saved_searches_workspace_created_idx").on(table.workspaceId, table.createdAt),
  ],
);

export const aiWorkspacePolicies = pgTable("ai_workspace_policies", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(false).notNull(),
  dailyRequestLimit: integer("daily_request_limit").default(10).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [check("ai_policy_limit_check", sql`${table.dailyRequestLimit} between 1 and 100`)]);

export const aiDraftStatus = pgEnum("ai_draft_status", ["running", "completed", "failed"]);
export const aiReviewStatus = pgEnum("ai_review_status", ["pending", "approved", "rejected"]);
export const aiDraftPurpose = pgEnum("ai_draft_purpose", ["strategy", "outreach"]);
export const aiDraftRuns = pgTable("ai_draft_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id").notNull(),
  actorUserId: uuid("actor_user_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  purpose: aiDraftPurpose("purpose").notNull(),
  status: aiDraftStatus("status").default("running").notNull(),
  reviewStatus: aiReviewStatus("review_status").default("pending").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  evidence: jsonb("evidence").$type<SalesEvidence[]>().notNull(),
  output: jsonb("output").$type<SalesDraft>(),
  errorCode: text("error_code"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  durationMs: integer("duration_ms"),
  reviewerUserId: uuid("reviewer_user_id"),
  reviewNote: text("review_note"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("ai_runs_workspace_request_unique").on(table.workspaceId, table.requestKey),
  index("ai_runs_workspace_created_idx").on(table.workspaceId, table.createdAt),
  index("ai_runs_workspace_lead_idx").on(table.workspaceId, table.leadId),
  foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "ai_runs_workspace_lead_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.workspaceId, table.actorUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "ai_runs_workspace_actor_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.reviewerUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "ai_runs_workspace_reviewer_fk" }).onDelete("restrict"),
  check("ai_runs_review_check", sql`(${table.reviewStatus} = 'pending' and ${table.reviewedAt} is null and ${table.reviewerUserId} is null) or (${table.status} = 'completed' and ${table.reviewedAt} is not null and ${table.reviewerUserId} is not null)`),
]);

export const proposalStatus = pgEnum("proposal_status", ["draft", "approved", "declined", "expired", "superseded"]);
export const proposals = pgTable("proposals", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id").notNull(),
  requestKey: uuid("request_key").notNull(),
  title: text("title").notNull(),
  status: proposalStatus("status").default("draft").notNull(),
  currentVersion: integer("current_version").default(1).notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  approvedByUserId: uuid("approved_by_user_id"),
  approvalNote: text("approval_note"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("proposals_workspace_id_unique").on(table.workspaceId, table.id),
  uniqueIndex("proposals_workspace_request_unique").on(table.workspaceId, table.requestKey),
  index("proposals_workspace_lead_idx").on(table.workspaceId, table.leadId, table.updatedAt),
  check("proposals_version_check", sql`${table.currentVersion} >= 1`),
  check("proposals_approval_check", sql`(${table.status} = 'approved' and ${table.approvedAt} is not null and ${table.approvedByUserId} is not null and ${table.approvalNote} is not null) or (${table.status} <> 'approved' and ${table.approvedAt} is null and ${table.approvedByUserId} is null and ${table.approvalNote} is null)`),
  foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "proposals_workspace_lead_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "proposals_workspace_creator_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.approvedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "proposals_workspace_approver_fk" }).onDelete("restrict"),
]);

export const proposalVersions = pgTable("proposal_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  proposalId: uuid("proposal_id").notNull(),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").$type<ProposalSnapshot>().notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("proposal_versions_workspace_proposal_version_unique").on(table.workspaceId, table.proposalId, table.version),
  index("proposal_versions_workspace_created_idx").on(table.workspaceId, table.createdAt),
  check("proposal_versions_version_check", sql`${table.version} >= 1`),
  foreignKey({ columns: [table.workspaceId, table.proposalId], foreignColumns: [proposals.workspaceId, proposals.id], name: "proposal_versions_workspace_proposal_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.workspaceId, table.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "proposal_versions_workspace_creator_fk" }).onDelete("restrict"),
]);

export const campaignStatus = pgEnum("campaign_status", ["draft", "reviewed"]);
export const campaignTemplates = pgTable("campaign_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(), subject: text("subject").notNull(), body: text("body").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("campaign_templates_workspace_id_unique").on(t.workspaceId, t.id),
  index("campaign_templates_workspace_created_idx").on(t.workspaceId, t.createdAt),
  check("campaign_templates_length_check", sql`char_length(${t.name}) between 2 and 100 and char_length(${t.subject}) between 2 and 200 and char_length(${t.body}) between 10 and 5000`),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "campaign_templates_creator_fk" }).onDelete("restrict"),
]);
export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(), requestKey: uuid("request_key").notNull(),
  status: campaignStatus("status").default("draft").notNull(),
  dailyRecipientCap: integer("daily_recipient_cap").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  reviewedByUserId: uuid("reviewed_by_user_id"), reviewNote: text("review_note"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  stagedAt: timestamp("staged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("campaigns_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("campaigns_workspace_request_unique").on(t.workspaceId, t.requestKey),
  index("campaigns_workspace_status_idx").on(t.workspaceId, t.status, t.updatedAt),
  check("campaigns_cap_check", sql`${t.dailyRecipientCap} between 1 and 100`),
  check("campaigns_review_check", sql`(${t.status} = 'draft' and ${t.reviewedAt} is null and ${t.reviewedByUserId} is null and ${t.reviewNote} is null and ${t.stagedAt} is null) or (${t.status} = 'reviewed' and ${t.reviewedAt} is not null and ${t.reviewedByUserId} is not null and ${t.reviewNote} is not null)`),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "campaigns_creator_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.reviewedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "campaigns_reviewer_fk" }).onDelete("restrict"),
]);
export const campaignSteps = pgTable("campaign_steps", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull(), templateId: uuid("template_id").notNull(),
  position: integer("position").notNull(), delayDays: integer("delay_days").notNull(),
}, (t) => [
  unique("campaign_steps_workspace_campaign_id_unique").on(t.workspaceId, t.campaignId, t.id),
  uniqueIndex("campaign_steps_position_unique").on(t.workspaceId, t.campaignId, t.position),
  index("campaign_steps_workspace_template_idx").on(t.workspaceId, t.templateId),
  check("campaign_steps_bounds_check", sql`${t.position} between 1 and 10 and ${t.delayDays} between 0 and 90`),
  foreignKey({ columns: [t.workspaceId, t.campaignId], foreignColumns: [campaigns.workspaceId, campaigns.id], name: "campaign_steps_campaign_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.templateId], foreignColumns: [campaignTemplates.workspaceId, campaignTemplates.id], name: "campaign_steps_template_fk" }).onDelete("restrict"),
]);
export const campaignRecipients = pgTable("campaign_recipients", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull(), contactId: uuid("contact_id").notNull(),
  normalizedEmail: text("normalized_email").notNull(), contactBasis: text("contact_basis").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("campaign_recipients_workspace_campaign_id_unique").on(t.workspaceId, t.campaignId, t.id),
  uniqueIndex("campaign_recipients_contact_unique").on(t.workspaceId, t.campaignId, t.contactId),
  uniqueIndex("campaign_recipients_email_unique").on(t.workspaceId, t.campaignId, t.normalizedEmail),
  index("campaign_recipients_workspace_contact_idx").on(t.workspaceId, t.contactId),
  check("campaign_recipients_basis_check", sql`char_length(${t.contactBasis}) between 10 and 500`),
  foreignKey({ columns: [t.workspaceId, t.campaignId], foreignColumns: [campaigns.workspaceId, campaigns.id], name: "campaign_recipients_campaign_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "campaign_recipients_contact_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "campaign_recipients_creator_fk" }).onDelete("restrict"),
]);

export const campaignMessageStatus = pgEnum("campaign_message_status", ["queued", "processing", "sent", "delivered", "bounced", "complained", "failed", "suppressed", "cancelled"]);
export const campaignEventKind = pgEnum("campaign_event_kind", ["delivered", "bounced", "complained", "unsubscribed"]);

export const campaignMessages = pgTable("campaign_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull(),
  stepId: uuid("step_id").notNull(),
  recipientId: uuid("recipient_id").notNull(),
  normalizedEmail: text("normalized_email").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  status: campaignMessageStatus("status").default("queued").notNull(),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  maxAttempts: integer("max_attempts").default(3).notNull(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  workerId: text("worker_id"),
  provider: text("provider"),
  providerMessageId: text("provider_message_id"),
  providerIdempotencyKey: uuid("provider_idempotency_key").defaultRandom().notNull(),
  lastErrorCode: text("last_error_code"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  bouncedAt: timestamp("bounced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("campaign_messages_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("campaign_messages_campaign_step_recipient_unique").on(t.workspaceId, t.campaignId, t.stepId, t.recipientId),
  uniqueIndex("campaign_messages_provider_message_unique").on(t.provider, t.providerMessageId).where(sql`${t.providerMessageId} is not null`),
  index("campaign_messages_queue_idx").on(t.status, t.scheduledFor, t.createdAt),
  index("campaign_messages_workspace_campaign_idx").on(t.workspaceId, t.campaignId, t.createdAt),
  check("campaign_messages_content_check", sql`char_length(${t.subject}) between 2 and 200 and char_length(${t.body}) between 10 and 5000`),
  check("campaign_messages_attempts_check", sql`${t.attempts} between 0 and ${t.maxAttempts} and ${t.maxAttempts} between 1 and 5`),
  foreignKey({ columns: [t.workspaceId, t.campaignId], foreignColumns: [campaigns.workspaceId, campaigns.id], name: "campaign_messages_campaign_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.campaignId, t.stepId], foreignColumns: [campaignSteps.workspaceId, campaignSteps.campaignId, campaignSteps.id], name: "campaign_messages_step_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.campaignId, t.recipientId], foreignColumns: [campaignRecipients.workspaceId, campaignRecipients.campaignId, campaignRecipients.id], name: "campaign_messages_recipient_fk" }).onDelete("restrict"),
]);

export const campaignDeliveryUsage = pgTable("campaign_delivery_usage", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull(),
  utcDate: text("utc_date").notNull(),
  reservedAttempts: integer("reserved_attempts").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.campaignId, t.utcDate] }),
  check("campaign_delivery_usage_date_check", sql`${t.utcDate} ~ '^\\d{4}-\\d{2}-\\d{2}$'`),
  check("campaign_delivery_usage_count_check", sql`${t.reservedAttempts} >= 0`),
  foreignKey({ columns: [t.workspaceId, t.campaignId], foreignColumns: [campaigns.workspaceId, campaigns.id], name: "campaign_delivery_usage_campaign_fk" }).onDelete("cascade"),
]);

export const campaignUnsubscribeTokens = pgTable("campaign_unsubscribe_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").notNull(),
  normalizedEmail: text("normalized_email").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("campaign_unsubscribe_tokens_hash_unique").on(t.tokenHash),
  uniqueIndex("campaign_unsubscribe_tokens_message_unique").on(t.workspaceId, t.messageId),
  index("campaign_unsubscribe_tokens_expires_idx").on(t.expiresAt),
  check("campaign_unsubscribe_tokens_hash_check", sql`char_length(${t.tokenHash}) = 64`),
  foreignKey({ columns: [t.workspaceId, t.messageId], foreignColumns: [campaignMessages.workspaceId, campaignMessages.id], name: "campaign_unsubscribe_tokens_message_fk" }).onDelete("cascade"),
]);

export const campaignProviderEvents = pgTable("campaign_provider_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").notNull(),
  provider: text("provider").notNull(),
  externalEventId: text("external_event_id").notNull(),
  kind: campaignEventKind("kind").notNull(),
  payloadHash: text("payload_hash").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("campaign_provider_events_provider_external_unique").on(t.provider, t.externalEventId),
  index("campaign_provider_events_workspace_message_idx").on(t.workspaceId, t.messageId, t.receivedAt),
  check("campaign_provider_events_fields_check", sql`char_length(${t.provider}) between 2 and 100 and char_length(${t.externalEventId}) between 1 and 300 and char_length(${t.payloadHash}) = 64`),
  foreignKey({ columns: [t.workspaceId, t.messageId], foreignColumns: [campaignMessages.workspaceId, campaignMessages.id], name: "campaign_provider_events_message_fk" }).onDelete("cascade"),
]);

/**
 * Public reference data loaded from an OpenStreetMap extract. It is global (not workspace-owned) and read-only to the
 * application: discovery copies selected rows into workspace-owned `companies` with source attribution.
 */
export const osmSource = pgSchema("osm_source");
export const osmDatasetStatus = osmSource.enum("dataset_status", ["importing", "ready", "failed", "superseded"]);

export const osmDatasets = osmSource.table(
  "datasets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    regionKey: text("region_key").notNull(),
    regionLabel: text("region_label").notNull(),
    sourceName: text("source_name").notNull(),
    sourceUrl: text("source_url").notNull(),
    sourceDataTimestamp: timestamp("source_data_timestamp", { withTimezone: true }).notNull(),
    sourceSha256: text("source_sha256"),
    licenseName: text("license_name").default("Open Database License (ODbL) 1.0").notNull(),
    licenseUrl: text("license_url").default("https://www.openstreetmap.org/copyright").notNull(),
    attribution: text("attribution").default("© OpenStreetMap contributors").notNull(),
    bbox: jsonb("bbox").$type<{ minLon: number; minLat: number; maxLon: number; maxLat: number }>().notNull(),
    status: osmDatasetStatus("status").default("importing").notNull(),
    placeCount: integer("place_count").default(0).notNull(),
    localityCount: integer("locality_count").default(0).notNull(),
    skippedCount: integer("skipped_count").default(0).notNull(),
    loaderVersion: text("loader_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [index("osm_datasets_region_status_idx").on(table.regionKey, table.status, table.completedAt)],
);

export const osmPlaces = osmSource.table(
  "places",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    datasetId: uuid("dataset_id").notNull().references(() => osmDatasets.id, { onDelete: "cascade" }),
    osmType: text("osm_type").notNull(),
    osmId: bigint("osm_id", { mode: "number" }).notNull(),
    name: text("name").notNull(),
    matchedTags: text("matched_tags").array().notNull(),
    industry: text("industry"),
    lat: doublePrecision("lat").notNull(),
    lon: doublePrecision("lon").notNull(),
    website: text("website"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    province: text("province"),
    tags: jsonb("tags").$type<Record<string, string>>().default({}).notNull(),
  },
  (table) => [
    uniqueIndex("osm_places_dataset_object_unique").on(table.datasetId, table.osmType, table.osmId),
    index("osm_places_dataset_location_idx").on(table.datasetId, table.lat, table.lon),
    index("osm_places_matched_tags_idx").using("gin", table.matchedTags),
    check("osm_places_osm_type_check", sql`${table.osmType} in ('node', 'way', 'relation')`),
    check("osm_places_coordinates_check", sql`${table.lat} between -90 and 90 and ${table.lon} between -180 and 180`),
  ],
);

export const osmLocalities = osmSource.table(
  "localities",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    datasetId: uuid("dataset_id").notNull().references(() => osmDatasets.id, { onDelete: "cascade" }),
    osmType: text("osm_type").notNull(),
    osmId: bigint("osm_id", { mode: "number" }).notNull(),
    name: text("name").notNull(),
    placeType: text("place_type").notNull(),
    lat: doublePrecision("lat").notNull(),
    lon: doublePrecision("lon").notNull(),
    population: integer("population"),
  },
  (table) => [
    uniqueIndex("osm_localities_dataset_object_unique").on(table.datasetId, table.osmType, table.osmId),
    index("osm_localities_dataset_name_idx").on(table.datasetId, sql`lower(${table.name})`),
    check("osm_localities_osm_type_check", sql`${table.osmType} in ('node', 'way', 'relation')`),
    check("osm_localities_place_type_check", sql`${table.placeType} in ('city', 'town', 'suburb', 'village', 'hamlet')`),
    check("osm_localities_coordinates_check", sql`${table.lat} between -90 and 90 and ${table.lon} between -180 and 180`),
  ],
);

/** Private file bytes live in the database: tenant-scoped, transactional, backed up, and never behind a public URL. */
const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType() { return "bytea"; },
  toDriver(value) { return value; },
  fromDriver(value) { return Buffer.from(value); },
});

export const kitAssets = pgTable("kit_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  kind: text("kind").notNull(),
  status: text("status").default("active").notNull(),
  currentVersion: integer("current_version").default(1).notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => [
  unique("kit_assets_workspace_id_unique").on(t.workspaceId, t.id),
  index("kit_assets_workspace_status_idx").on(t.workspaceId, t.status, t.updatedAt),
  check("kit_assets_title_check", sql`char_length(${t.title}) between 1 and 160`),
  check("kit_assets_kind_check", sql`${t.kind} in ('pdf', 'image')`),
  check("kit_assets_status_check", sql`(${t.status} = 'active' and ${t.archivedAt} is null) or (${t.status} = 'archived' and ${t.archivedAt} is not null)`),
  check("kit_assets_version_check", sql`${t.currentVersion} >= 1`),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_assets_creator_fk" }).onDelete("restrict"),
]);

export const kitAssetVersions = pgTable("kit_asset_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  assetId: uuid("asset_id").notNull(),
  version: integer("version").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  sha256: text("sha256").notNull(),
  pageCount: integer("page_count"),
  width: integer("width"),
  height: integer("height"),
  data: bytea("data").notNull(),
  uploadedByUserId: uuid("uploaded_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  // A constraint (not an index) because kit_pack_assets references it and drizzle emits indexes after foreign keys.
  unique("kit_asset_versions_unique").on(t.workspaceId, t.assetId, t.version),
  check("kit_asset_versions_version_check", sql`${t.version} >= 1`),
  check("kit_asset_versions_type_check", sql`${t.contentType} in ('application/pdf', 'image/png', 'image/jpeg')`),
  check("kit_asset_versions_size_check", sql`${t.byteSize} between 1 and 4000000 and octet_length(${t.data}) = ${t.byteSize}`),
  check("kit_asset_versions_sha_check", sql`char_length(${t.sha256}) = 64`),
  check("kit_asset_versions_filename_check", sql`char_length(${t.filename}) between 1 and 120`),
  foreignKey({ columns: [t.workspaceId, t.assetId], foreignColumns: [kitAssets.workspaceId, kitAssets.id], name: "kit_asset_versions_asset_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.uploadedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_asset_versions_uploader_fk" }).onDelete("restrict"),
]);

export const capabilityKits = pgTable("capability_kits", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: text("status").default("active").notNull(),
  currentVersion: integer("current_version").default(1).notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => [
  unique("capability_kits_workspace_id_unique").on(t.workspaceId, t.id),
  index("capability_kits_workspace_status_idx").on(t.workspaceId, t.status, t.updatedAt),
  check("capability_kits_name_check", sql`char_length(${t.name}) between 2 and 120`),
  check("capability_kits_status_check", sql`(${t.status} = 'active' and ${t.archivedAt} is null) or (${t.status} = 'archived' and ${t.archivedAt} is not null)`),
  check("capability_kits_version_check", sql`${t.currentVersion} >= 1`),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "capability_kits_creator_fk" }).onDelete("restrict"),
]);

export const capabilityKitVersions = pgTable("capability_kit_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  kitId: uuid("kit_id").notNull(),
  version: integer("version").notNull(),
  content: jsonb("content").$type<KitContent>().notNull(),
  changeNote: text("change_note"),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("capability_kit_versions_unique").on(t.workspaceId, t.kitId, t.version),
  check("capability_kit_versions_version_check", sql`${t.version} >= 1`),
  check("capability_kit_versions_note_check", sql`${t.changeNote} is null or char_length(${t.changeNote}) <= 300`),
  foreignKey({ columns: [t.workspaceId, t.kitId], foreignColumns: [capabilityKits.workspaceId, capabilityKits.id], name: "capability_kit_versions_kit_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "capability_kit_versions_creator_fk" }).onDelete("restrict"),
]);

export const caseStudies = pgTable("case_studies", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  projectName: text("project_name").notNull(),
  problem: text("problem").default("").notNull(),
  solution: text("solution").default("").notNull(),
  techStack: jsonb("tech_stack").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  responsibilities: text("responsibilities").default("").notNull(),
  architectureSummary: text("architecture_summary").default("").notNull(),
  repositoryUrl: text("repository_url"),
  demoUrl: text("demo_url"),
  results: text("results"),
  resultsVerified: boolean("results_verified").default(false).notNull(),
  developmentStatus: text("development_status").notNull(),
  status: text("status").default("active").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => [
  unique("case_studies_workspace_id_unique").on(t.workspaceId, t.id),
  index("case_studies_workspace_status_idx").on(t.workspaceId, t.status, t.updatedAt),
  check("case_studies_name_check", sql`char_length(${t.projectName}) between 2 and 160`),
  check("case_studies_development_status_check", sql`${t.developmentStatus} in ('concept', 'in_development', 'prototype', 'live', 'retired')`),
  check("case_studies_status_check", sql`(${t.status} = 'active' and ${t.archivedAt} is null) or (${t.status} = 'archived' and ${t.archivedAt} is not null)`),
  check("case_studies_urls_check", sql`(${t.repositoryUrl} is null or ${t.repositoryUrl} like 'https://%') and (${t.demoUrl} is null or ${t.demoUrl} like 'https://%')`),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "case_studies_creator_fk" }).onDelete("restrict"),
]);

export const caseStudyAssets = pgTable("case_study_assets", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  caseStudyId: uuid("case_study_id").notNull(),
  assetId: uuid("asset_id").notNull(),
  position: integer("position").default(0).notNull(),
  caption: text("caption"),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.caseStudyId, t.assetId], name: "case_study_assets_pk" }),
  check("case_study_assets_caption_check", sql`${t.caption} is null or char_length(${t.caption}) <= 200`),
  foreignKey({ columns: [t.workspaceId, t.caseStudyId], foreignColumns: [caseStudies.workspaceId, caseStudies.id], name: "case_study_assets_case_study_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.assetId], foreignColumns: [kitAssets.workspaceId, kitAssets.id], name: "case_study_assets_asset_fk" }).onDelete("restrict"),
]);

export const kitPacks = pgTable("kit_packs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  kitId: uuid("kit_id").notNull(),
  kitVersion: integer("kit_version").notNull(),
  templateKey: text("template_key").notNull(),
  title: text("title").notNull(),
  recipientName: text("recipient_name").notNull(),
  recipientOrganisation: text("recipient_organisation"),
  message: text("message").default("").notNull(),
  leadId: uuid("lead_id"),
  status: text("status").default("draft").notNull(),
  approvedByUserId: uuid("approved_by_user_id"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedDigest: text("approved_digest"),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("kit_packs_workspace_id_unique").on(t.workspaceId, t.id),
  index("kit_packs_workspace_status_idx").on(t.workspaceId, t.status, t.updatedAt),
  check("kit_packs_template_check", sql`${t.templateKey} in ('senior_developer_application', 'saas_architect_application', 'full_stack_engineer_application', 'software_development_proposal', 'ecommerce_development_proposal', 'ai_automation_proposal', 'partnership_introduction')`),
  check("kit_packs_text_check", sql`char_length(${t.title}) between 2 and 160 and char_length(${t.recipientName}) between 2 and 120 and char_length(${t.message}) <= 5000`),
  check("kit_packs_status_check", sql`(${t.status} = 'draft' and ${t.approvedAt} is null and ${t.approvedByUserId} is null and ${t.approvedDigest} is null) or (${t.status} = 'approved' and ${t.approvedAt} is not null and ${t.approvedByUserId} is not null and char_length(${t.approvedDigest}) = 64)`),
  foreignKey({ columns: [t.workspaceId, t.kitId, t.kitVersion], foreignColumns: [capabilityKitVersions.workspaceId, capabilityKitVersions.kitId, capabilityKitVersions.version], name: "kit_packs_kit_version_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "kit_packs_lead_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_packs_creator_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.approvedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_packs_approver_fk" }).onDelete("restrict"),
]);

export const kitPackCaseStudies = pgTable("kit_pack_case_studies", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  packId: uuid("pack_id").notNull(),
  caseStudyId: uuid("case_study_id").notNull(),
  position: integer("position").default(0).notNull(),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.packId, t.caseStudyId], name: "kit_pack_case_studies_pk" }),
  foreignKey({ columns: [t.workspaceId, t.packId], foreignColumns: [kitPacks.workspaceId, kitPacks.id], name: "kit_pack_case_studies_pack_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.caseStudyId], foreignColumns: [caseStudies.workspaceId, caseStudies.id], name: "kit_pack_case_studies_case_study_fk" }).onDelete("restrict"),
]);

export const kitPackAssets = pgTable("kit_pack_assets", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  packId: uuid("pack_id").notNull(),
  assetId: uuid("asset_id").notNull(),
  assetVersion: integer("asset_version").notNull(),
  position: integer("position").default(0).notNull(),
}, (t) => [
  primaryKey({ columns: [t.workspaceId, t.packId, t.assetId], name: "kit_pack_assets_pk" }),
  foreignKey({ columns: [t.workspaceId, t.packId], foreignColumns: [kitPacks.workspaceId, kitPacks.id], name: "kit_pack_assets_pack_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.assetId, t.assetVersion], foreignColumns: [kitAssetVersions.workspaceId, kitAssetVersions.assetId, kitAssetVersions.version], name: "kit_pack_assets_version_fk" }).onDelete("restrict"),
]);

export const kitAttachments = pgTable("kit_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  packId: uuid("pack_id").notNull(),
  targetType: text("target_type").notNull(),
  proposalId: uuid("proposal_id"),
  leadId: uuid("lead_id"),
  campaignId: uuid("campaign_id"),
  attachedByUserId: uuid("attached_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("kit_attachments_pack_target_unique").on(t.workspaceId, t.packId, t.targetType, sql`coalesce(${t.proposalId}, ${t.leadId}, ${t.campaignId})`),
  index("kit_attachments_workspace_pack_idx").on(t.workspaceId, t.packId),
  check("kit_attachments_target_check", sql`(${t.targetType} = 'proposal' and ${t.proposalId} is not null and ${t.leadId} is null and ${t.campaignId} is null) or (${t.targetType} = 'lead' and ${t.leadId} is not null and ${t.proposalId} is null and ${t.campaignId} is null) or (${t.targetType} = 'campaign' and ${t.campaignId} is not null and ${t.proposalId} is null and ${t.leadId} is null)`),
  foreignKey({ columns: [t.workspaceId, t.packId], foreignColumns: [kitPacks.workspaceId, kitPacks.id], name: "kit_attachments_pack_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.proposalId], foreignColumns: [proposals.workspaceId, proposals.id], name: "kit_attachments_proposal_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "kit_attachments_lead_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.campaignId], foreignColumns: [campaigns.workspaceId, campaigns.id], name: "kit_attachments_campaign_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.attachedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_attachments_attacher_fk" }).onDelete("restrict"),
]);

export const kitShareLinks = pgTable("kit_share_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  packId: uuid("pack_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedByUserId: uuid("revoked_by_user_id"),
  maxDownloads: integer("max_downloads"),
  downloadCount: integer("download_count").default(0).notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("kit_share_links_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("kit_share_links_token_hash_unique").on(t.tokenHash),
  index("kit_share_links_workspace_pack_idx").on(t.workspaceId, t.packId, t.createdAt),
  check("kit_share_links_hash_check", sql`char_length(${t.tokenHash}) = 64`),
  check("kit_share_links_limits_check", sql`${t.downloadCount} >= 0 and (${t.maxDownloads} is null or ${t.maxDownloads} between 1 and 100) and ${t.expiresAt} > ${t.createdAt}`),
  check("kit_share_links_revocation_check", sql`(${t.revokedAt} is null) = (${t.revokedByUserId} is null)`),
  foreignKey({ columns: [t.workspaceId, t.packId], foreignColumns: [kitPacks.workspaceId, kitPacks.id], name: "kit_share_links_pack_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.workspaceId, t.createdByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_share_links_creator_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.revokedByUserId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId], name: "kit_share_links_revoker_fk" }).onDelete("restrict"),
]);

export const kitAccessEvents = pgTable("kit_access_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  linkId: uuid("link_id"),
  packId: uuid("pack_id"),
  assetId: uuid("asset_id"),
  eventType: text("event_type").notNull(),
  actorUserId: uuid("actor_user_id"),
  ipHash: text("ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("kit_access_events_workspace_created_idx").on(t.workspaceId, t.createdAt),
  index("kit_access_events_link_idx").on(t.workspaceId, t.linkId, t.createdAt),
  check("kit_access_events_type_check", sql`${t.eventType} in ('link_download', 'link_denied_expired', 'link_denied_revoked', 'link_denied_limit', 'pack_download', 'asset_download')`),
  check("kit_access_events_ip_check", sql`${t.ipHash} is null or char_length(${t.ipHash}) = 64`),
  foreignKey({ columns: [t.workspaceId, t.linkId], foreignColumns: [kitShareLinks.workspaceId, kitShareLinks.id], name: "kit_access_events_link_fk" }).onDelete("cascade"),
]);

export const schema = {
  users,
  accounts,
  authRateLimitWindows,
  authActionTokens,
  authSecurityEvents,
  sessions,
  verificationTokens,
  workspaces,
  workspaceMembers,
  workspaceInvitations,
  services,
  idealCustomerProfiles,
  onboardingProgress,
  auditLogs,
  companies,
  companySources,
  discoveryRuns,
  savedSearches,
  websites,
  websiteAudits,
  auditJobs,
  auditPages,
  auditFindings,
  leadScores,
  opportunities,
  opportunityEvidence,
  leads,
  contacts,
  deals,
  crmNotes,
  crmTasks,
  crmActivities,
  suppressionEntries,
  aiWorkspacePolicies,
  aiDraftRuns,
  proposals,
  proposalVersions,
  campaignTemplates,
  campaigns,
  campaignSteps,
  campaignRecipients,
  campaignMessages,
  campaignDeliveryUsage,
  campaignUnsubscribeTokens,
  campaignProviderEvents,
  osmDatasets,
  osmPlaces,
  osmLocalities,
  kitAssets,
  kitAssetVersions,
  capabilityKits,
  capabilityKitVersions,
  caseStudies,
  caseStudyAssets,
  kitPacks,
  kitPackCaseStudies,
  kitPackAssets,
  kitAttachments,
  kitShareLinks,
  kitAccessEvents,
};
