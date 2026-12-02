import { and, eq, inArray, or, sql } from "drizzle-orm";
import { getServerEnv } from "@/config/env";
import { normalizePhone } from "@/modules/crm/validation";
import { companyDedupeKey, normalizeDomain, type CompanyCsvRow } from "@/modules/prospecting/csv";
import { getCountry } from "@/modules/prospecting/geography";
import { OSM_INDUSTRY_FILTERS } from "@/modules/prospecting/overpass";
import {
  DiscoveryProviderError,
  type BusinessSearchRecord,
  type ProviderDataKind,
} from "@/modules/prospecting/providers";
import { qualifyBusiness, type Qualification } from "@/modules/prospecting/qualification";
import {
  decodeOffsetCursor,
  isOffsetCursor,
  isRefined,
  matchesRefinements,
  paginate,
  parseRefinements,
  sortRankable,
  type Refinements,
} from "@/modules/prospecting/refinements";
import { hasCapability, type WorkspaceScope } from "@/modules/workspaces/scope";
import { getDatabase } from "@/server/db";
import { auditLogs, companies, companySources, discoveryRuns } from "@/server/db/schema";
import { signCandidate, verifyCandidate } from "./candidate-token";
import {
  DiscoveryUnavailableError,
  discoveryProvidersFor,
  markRunFailed,
  parseDiscoveryInput,
  providerSourceKey,
  reserveDiscoveryRun,
  runFilters,
  toCompanyRow,
  toSearchQuery,
  type DiscoveryDeps,
  type ParsedDiscoveryInput,
} from "./discovery";
import { upsertCompanyRow } from "./imports";
import { selectProvider } from "./provider-router";

export type DiscoverySearchDeps = DiscoveryDeps & Readonly<{ secret?: string }>;

/** A refined search reads at most this many records from the source, then filters, sorts and pages them. */
export const MAX_SCAN_RECORDS = 5_000;
const MAX_SCAN_PAGES = 60;
const REFINED_PAGE_SIZE = 50;
const MAX_DUPLICATE_SIGNALS = 3;

export type DuplicateSignal = Readonly<{
  companyId: string;
  companyName: string;
  reason: "same_domain" | "same_phone" | "same_email";
  /** Plain-language reason shown to the user. A signal never merges anything. */
  explanation: string;
}>;

export type DiscoveryCandidate = Readonly<{
  /** Signed, workspace-bound reference used to save this result. It is not an authorisation by itself. */
  token: string;
  externalId: string;
  name: string;
  website: string | null;
  domain: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  industry: string | null;
  countryCode: string;
  sourceUrl: string | null;
  /** Set when this business is already a company in this workspace. */
  existingCompanyId: string | null;
  /** Why `existingCompanyId` is set: the identical source record was saved earlier, or the same business key matched. */
  existingBasis: "same_source" | "same_business" | null;
  qualification: Qualification;
  categories: readonly string[];
  distanceKm: number | null;
  /** Workspace companies that share a website domain, phone or email with this result but were not matched as the same business. */
  possibleDuplicates: readonly DuplicateSignal[];
}>;

export type DiscoveryPreview = Readonly<{
  providerId: string;
  providerName: string;
  dataKind: ProviderDataKind | null;
  attribution: string;
  licenseName: string;
  licenseUrl: string;
  coverageBasis: string;
  query: ParsedDiscoveryInput;
  candidates: readonly DiscoveryCandidate[];
  /** Present when there are more results for the same search and filters. */
  nextCursor: string | null;
  /** Filters the chosen provider cannot apply. They were ignored, and the UI must say so. */
  ignoredFilters: readonly string[];
  skipped: number;
  refinements: Refinements;
  /** Exact number of businesses matching the filters. Null when the search is not refined, because the source pages lazily. */
  totalMatches: number | null;
  /** How many source records were read to compute `totalMatches`. Null when the search is not refined. */
  scanned: number | null;
  /** True when the source had more records than the scan limit, so the counts cover only the nearest ones. */
  scanTruncated: boolean;
}>;

const toNullable = (value: string | undefined): string | null => value ?? null;
const firstListed = (value: string | undefined): string | undefined => value?.split(";")[0]?.trim() || undefined;
const phoneDigits = (value: string | undefined): string | null => normalizePhone(firstListed(value))?.replace(/\D/gu, "") ?? null;

/** Qualification of one source record. Uses the raw record so malformed values stay visible instead of being dropped silently. */
export function qualifyRecord(record: BusinessSearchRecord, row: CompanyCsvRow, providerId: string, provenance: Readonly<Record<string, string>>): Qualification {
  return qualifyBusiness({
    name: record.name.value,
    industry: record.industry?.value ?? null,
    website: record.website?.value ?? null,
    phone: record.phone?.value ?? null,
    email: record.email?.value ?? null,
    address: record.address?.value ?? null,
    city: record.city?.value ?? null,
    cityInferred: record.city?.kind === "inferred",
    countryCode: row.country_code ?? null,
    location: record.location ?? null,
    distanceKm: record.distanceKm ?? null,
    source: { provider: providerId, datasetId: provenance["dataset_id"] ?? null, observedAt: provenance["dataset_data_timestamp"] ?? record.name.observedAt },
  });
}

type Scored = Readonly<{
  record: BusinessSearchRecord;
  row: CompanyCsvRow;
  externalId: string;
  qualification: Qualification;
  categories: readonly string[];
  distanceKm: number | null;
}>;

/** Reads every page the source offers, up to the scan limit, so filters and sorting see the whole result set rather than one page. */
async function scanProvider(
  provider: Awaited<ReturnType<typeof selectProvider>>["provider"],
  query: ReturnType<typeof toSearchQuery>,
): Promise<Readonly<{ records: readonly BusinessSearchRecord[]; provenance: Readonly<Record<string, string>>; truncated: boolean }>> {
  const records: BusinessSearchRecord[] = [];
  let provenance: Readonly<Record<string, string>> = {};
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < MAX_SCAN_PAGES; pageIndex += 1) {
    const result = await provider.search(cursor ? { ...query, cursor } : query);
    records.push(...result.records);
    provenance = result.provenance ?? provenance;
    cursor = result.cursor;
    if (!cursor) return { records, provenance, truncated: false };
    if (records.length >= MAX_SCAN_RECORDS) break;
  }
  return { records: records.slice(0, MAX_SCAN_RECORDS), provenance, truncated: true };
}

/**
 * Searches the provider that covers the place and returns normalised, qualified, de-duplicated candidates without saving any.
 * The search still counts against the workspace's rate limit and is recorded as a run, so previews cannot bypass quotas.
 *
 * Without filters, results page lazily in the provider's distance order. With filters or a score/completeness sort, the
 * result set is read (bounded by `MAX_SCAN_RECORDS`), scored, filtered, sorted and then paged, so totals are exact.
 */
export async function previewCompanyDiscovery(
  scope: WorkspaceScope,
  rawInput: unknown,
  cursor: string | undefined,
  deps: DiscoverySearchDeps = {},
  rawRefinements: unknown = {},
): Promise<DiscoveryPreview> {
  if (!hasCapability(scope, "write")) throw new DiscoveryProviderError("invalid_query", "You do not have permission to search for companies in this workspace.");
  const providers = discoveryProvidersFor(deps);
  if (providers.length === 0) throw new DiscoveryUnavailableError();
  const now = deps.now ?? (() => new Date());

  const input = parseDiscoveryInput(rawInput);
  const refinements = parseRefinements(rawRefinements);
  if (refinements.category && !OSM_INDUSTRY_FILTERS[input.industry]?.includes(refinements.category)) {
    throw new DiscoveryProviderError("invalid_query", "That category does not belong to the chosen industry.");
  }
  const refined = isRefined(refinements);
  if (cursor !== undefined && refined !== isOffsetCursor(cursor)) {
    throw new DiscoveryProviderError("invalid_query", "The page marker does not match these filters. Start the search again.");
  }
  const offset = refined ? decodeOffsetCursor(cursor) : 0;

  const query = toSearchQuery(input);
  const { provider, basis } = await selectProvider(providers, query);
  const capabilities = provider.capabilities;
  if (input.keyword && capabilities && !capabilities.keyword) {
    throw new DiscoveryProviderError("invalid_query", `${provider.displayName} cannot filter by keyword. Clear the keyword to search.`);
  }
  const ignoredFilters = input.province && capabilities && !capabilities.region
    ? [`${getCountry(input.countryCode)?.regionLabel ?? "Region"} is not supported by ${provider.displayName} and was ignored.`]
    : [];

  const runId = await reserveDiscoveryRun(scope, provider, { ...runFilters(input), preview: true, refined }, now);
  let records: readonly BusinessSearchRecord[];
  let provenance: Readonly<Record<string, string>> = {};
  let providerCursor: string | undefined;
  let truncated = false;
  try {
    if (refined) {
      const scan = await scanProvider(provider, query);
      records = scan.records;
      provenance = scan.provenance;
      truncated = scan.truncated;
    } else {
      const page = await provider.search(cursor ? { ...query, cursor } : query);
      records = page.records;
      provenance = page.provenance ?? {};
      providerCursor = page.cursor;
    }
  } catch (error) {
    const known = error instanceof DiscoveryProviderError
      ? error
      : new DiscoveryProviderError("provider_unavailable", "The search failed unexpectedly. Nothing was saved.");
    await markRunFailed(runId, scope.workspaceId, scope.userId, known.code);
    throw known;
  }

  const scored = records.flatMap((record): Scored[] => {
    const mapped = toCompanyRow(record, input.countryCode);
    if (!mapped) return [];
    return [{
      record,
      row: mapped.row,
      externalId: record.externalId,
      qualification: qualifyRecord(record, mapped.row, provider.id, provenance),
      categories: record.categories ?? [],
      distanceKm: record.distanceKm ?? null,
    }];
  });
  const skipped = records.length - scored.length;

  let shown: readonly Scored[] = scored;
  let nextCursor: string | null = providerCursor ?? null;
  let totalMatches: number | null = null;
  if (refined) {
    const matching = sortRankable(scored.filter((item) => matchesRefinements(item, refinements)), refinements.sort);
    totalMatches = matching.length;
    const paged = paginate(matching, offset, REFINED_PAGE_SIZE);
    shown = paged.page;
    nextCursor = paged.nextCursor;
  }

  const secret = deps.secret ?? getServerEnv().AUTH_SECRET;
  const db = getDatabase();
  const keys = shown.map(({ row }) => companyDedupeKey(row));
  const sourceKeys = shown.map(({ record }) => providerSourceKey(provider.id, record.externalId));
  const existing = keys.length === 0 ? [] : await db.select({ id: companies.id, dedupeKey: companies.dedupeKey }).from(companies).where(and(
    eq(companies.workspaceId, scope.workspaceId),
    inArray(companies.dedupeKey, keys),
  ));
  const existingByKey = new Map(existing.map((company) => [company.dedupeKey, company.id]));
  // A source record only identifies a company within its own country, so the same id in another country is never matched.
  const knownSources = sourceKeys.length === 0 ? [] : await db.select({ companyId: companySources.companyId, sourceKey: companySources.sourceKey }).from(companySources)
    .innerJoin(companies, and(eq(companies.workspaceId, companySources.workspaceId), eq(companies.id, companySources.companyId)))
    .where(and(
      eq(companySources.workspaceId, scope.workspaceId),
      eq(companies.countryCode, input.countryCode),
      inArray(companySources.sourceKey, sourceKeys),
    ));
  const companyBySource = new Map(knownSources.map((source) => [source.sourceKey, source.companyId]));
  const duplicateSignals = await findDuplicateSignals(scope, shown.filter(({ record, row }) =>
    !companyBySource.has(providerSourceKey(provider.id, record.externalId)) && !existingByKey.has(companyDedupeKey(row))));

  const candidates = shown.map(({ record, row, qualification, categories, distanceKm }): DiscoveryCandidate => {
    const bySource = companyBySource.get(providerSourceKey(provider.id, record.externalId)) ?? null;
    const byKey = existingByKey.get(companyDedupeKey(row)) ?? null;
    return {
      token: signCandidate(secret, scope.workspaceId, { provider: provider.id, country: input.countryCode, record, provenance }, now()),
      externalId: record.externalId,
      name: row.name,
      website: toNullable(row.website),
      domain: normalizeDomain(row.website) ?? null,
      phone: toNullable(row.phone),
      email: toNullable(row.email),
      address: toNullable(row.address),
      city: toNullable(row.city),
      region: toNullable(row.province),
      industry: toNullable(row.industry),
      countryCode: input.countryCode,
      sourceUrl: toNullable(row.source_url),
      existingCompanyId: bySource ?? byKey,
      existingBasis: bySource ? "same_source" : byKey ? "same_business" : null,
      qualification,
      categories,
      distanceKm,
      possibleDuplicates: duplicateSignals.get(record.externalId) ?? [],
    };
  });

  await db.transaction(async (tx) => {
    await tx.update(discoveryRuns).set({ status: "completed", resultCount: candidates.length, completedAt: new Date() }).where(and(
      eq(discoveryRuns.workspaceId, scope.workspaceId),
      eq(discoveryRuns.id, runId),
    ));
    await tx.insert(auditLogs).values({
      workspaceId: scope.workspaceId,
      actorUserId: scope.userId,
      action: "prospecting.discovery_preview",
      targetType: "discovery_run",
      targetId: runId,
      metadata: { provider: provider.id, found: candidates.length, skipped, refined, ...(totalMatches !== null ? { matched: totalMatches, scanned: records.length } : {}) },
    });
  });

  return {
    providerId: provider.id,
    providerName: provider.displayName,
    dataKind: capabilities?.dataKind ?? null,
    attribution: provider.license.attribution,
    licenseName: provider.license.name,
    licenseUrl: provider.license.url,
    coverageBasis: basis,
    query: input,
    candidates,
    nextCursor,
    ignoredFilters,
    skipped,
    refinements,
    totalMatches,
    scanned: refined ? records.length : null,
    scanTruncated: truncated,
  };
}

/**
 * Finds workspace companies that share a website domain, phone number or email with a result but were not matched as
 * the same business. These are hints for a human to review; nothing is merged and nothing is blocked. Scoped to one workspace.
 */
async function findDuplicateSignals(scope: WorkspaceScope, items: readonly Scored[]): Promise<Map<string, readonly DuplicateSignal[]>> {
  const result = new Map<string, readonly DuplicateSignal[]>();
  const domains = new Set<string>();
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const { row } of items) {
    const domain = normalizeDomain(row.website);
    if (domain) domains.add(domain);
    const digits = phoneDigits(row.phone);
    if (digits) phones.add(digits);
    const email = firstListed(row.email)?.toLowerCase();
    if (email) emails.add(email);
  }
  const conditions = [
    domains.size > 0 ? inArray(companies.domain, [...domains]) : undefined,
    emails.size > 0 ? inArray(sql<string>`lower(${companies.email})`, [...emails]) : undefined,
    phones.size > 0 ? inArray(sql<string>`regexp_replace(${companies.phone}, '[^0-9]', '', 'g')`, [...phones]) : undefined,
  ].filter((condition) => condition !== undefined);
  if (conditions.length === 0) return result;

  const matches = await getDatabase().select({ id: companies.id, name: companies.name, domain: companies.domain, phone: companies.phone, email: companies.email })
    .from(companies).where(and(eq(companies.workspaceId, scope.workspaceId), or(...conditions))).limit(500);

  for (const { row, record } of items) {
    const domain = normalizeDomain(row.website);
    const digits = phoneDigits(row.phone);
    const email = firstListed(row.email)?.toLowerCase();
    const signals: DuplicateSignal[] = [];
    for (const company of matches) {
      if (domain && company.domain === domain) {
        signals.push({ companyId: company.id, companyName: company.name, reason: "same_domain", explanation: `${company.name} in this workspace already uses the website ${domain}. This may be the same business. It was not merged automatically.` });
      } else if (digits && company.phone && phoneDigits(company.phone) === digits) {
        signals.push({ companyId: company.id, companyName: company.name, reason: "same_phone", explanation: `${company.name} in this workspace lists the same phone number. This may be the same business. It was not merged automatically.` });
      } else if (email && company.email?.toLowerCase() === email) {
        signals.push({ companyId: company.id, companyName: company.name, reason: "same_email", explanation: `${company.name} in this workspace lists the same email address. This may be the same business. It was not merged automatically.` });
      }
    }
    if (signals.length > 0) result.set(record.externalId, signals.slice(0, MAX_DUPLICATE_SIGNALS));
  }
  return result;
}

export type SavedCandidate = Readonly<{ companyId: string; name: string; created: boolean }>;

/**
 * Saves one previewed result as a workspace company. Only a token this server signed for this workspace is accepted,
 * so the browser cannot inject arbitrary company data. Existing user-entered fields are never overwritten.
 *
 * Identity is checked by the source record first: if this exact source record was saved before, that company is returned
 * unchanged, so editing a company's website or name can never cause a second copy to be created from the same record.
 */
export async function saveDiscoveredCandidate(scope: WorkspaceScope, token: string, deps: DiscoverySearchDeps = {}): Promise<SavedCandidate> {
  if (!hasCapability(scope, "write")) throw new DiscoveryProviderError("invalid_query", "You do not have permission to save companies in this workspace.");
  const now = (deps.now ?? (() => new Date()))();
  const payload = verifyCandidate(deps.secret ?? getServerEnv().AUTH_SECRET, scope.workspaceId, token, now);
  if (!payload) throw new DiscoveryProviderError("invalid_query", "This search result has expired or is not valid. Search again to save it.");
  const mapped = toCompanyRow(payload.record, payload.country);
  if (!mapped) throw new DiscoveryProviderError("invalid_query", "This result does not have enough valid data to save.");

  const observedAt = new Date(payload.provenance["dataset_data_timestamp"] ?? "");
  const sourceKey = providerSourceKey(payload.provider, payload.record.externalId);
  const qualification = qualifyRecord(payload.record, mapped.row, payload.provider, payload.provenance);
  return getDatabase().transaction(async (tx) => {
    const [known] = await tx.select({ companyId: companySources.companyId, name: companies.name }).from(companySources)
      .innerJoin(companies, and(eq(companies.workspaceId, companySources.workspaceId), eq(companies.id, companySources.companyId)))
      .where(and(eq(companySources.workspaceId, scope.workspaceId), eq(companySources.sourceKey, sourceKey), eq(companies.countryCode, mapped.row.country_code ?? payload.country))).limit(1);
    if (known) {
      await tx.insert(auditLogs).values({
        workspaceId: scope.workspaceId,
        actorUserId: scope.userId,
        action: "prospecting.discovery_company_saved",
        targetType: "company",
        targetId: known.companyId,
        metadata: { provider: payload.provider, created: false, matchedBy: "source_record" },
      });
      return { companyId: known.companyId, name: known.name, created: false };
    }
    const outcome = await upsertCompanyRow(tx, scope, mapped.row, {
      provider: payload.provider,
      kind: "observed",
      confidence: "medium",
      sourceKey,
      mode: "fill_missing",
      ...(Number.isNaN(observedAt.getTime()) ? {} : { observedAt }),
      snapshotExtras: {
        ...payload.provenance,
        ...mapped.basis,
        qualification_model: qualification.modelVersion,
        qualification_score: String(qualification.totalScore),
        qualification_confidence: qualification.confidence.level,
        qualification_website_status: qualification.website.status,
        qualification_completeness_percent: String(qualification.completenessPercent),
        ...(payload.record.distanceKm !== undefined ? { qualification_distance_km: String(payload.record.distanceKm) } : {}),
        ...(payload.record.location ? { source_lat: String(payload.record.location.lat), source_lon: String(payload.record.location.lon) } : {}),
      },
    });
    const [company] = await tx.select({ id: companies.id }).from(companies).where(and(
      eq(companies.workspaceId, scope.workspaceId),
      eq(companies.dedupeKey, companyDedupeKey(mapped.row)),
    )).limit(1);
    if (!company) throw new Error("Saved company could not be found");
    await tx.insert(auditLogs).values({
      workspaceId: scope.workspaceId,
      actorUserId: scope.userId,
      action: "prospecting.discovery_company_saved",
      targetType: "company",
      targetId: company.id,
      metadata: { provider: payload.provider, created: outcome === "created", qualificationModel: qualification.modelVersion, qualificationScore: qualification.totalScore },
    });
    return { companyId: company.id, name: mapped.row.name, created: outcome === "created" };
  });
}
