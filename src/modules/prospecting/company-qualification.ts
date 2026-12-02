import { qualifyBusiness, type Qualification } from "./qualification";

export type StoredCompany = Readonly<{
  name: string;
  industry: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  countryCode: string | null;
}>;

export type StoredSource = Readonly<{
  provider: string;
  kind: string;
  observedAt: Date;
  snapshot: Readonly<Record<string, string | number | null>>;
}>;

/** What was recorded when the company was saved from Discovery. It is a historical fact and is never rewritten. */
export type DiscoverySnapshot = Readonly<{
  modelVersion: string;
  score: number;
  confidence: string | null;
  websiteStatus: string | null;
  completenessPercent: number | null;
}>;

export type StoredQualification = Readonly<{
  /** Recomputed now from the current company record, so manual CRM edits are reflected and nothing is overwritten. */
  current: Qualification;
  atDiscovery: DiscoverySnapshot | null;
  /** True when the model version or the score differs from the saved snapshot. */
  changedSinceDiscovery: boolean;
}>;

function text(value: string | number | null | undefined): string | null {
  return typeof value === "string" && value.trim() ? value : typeof value === "number" ? String(value) : null;
}

function number(value: string | number | null | undefined): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Qualifies a saved company from its current fields and the provenance of its newest external source. Pure and
 * deterministic: the same company and sources always give the same result, and no network request is made.
 */
export function qualifyStoredCompany(company: StoredCompany, sources: readonly StoredSource[]): StoredQualification {
  const external = sources.filter((source) => source.kind !== "user_supplied").toSorted((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  const qualified = external.find((source) => text(source.snapshot["qualification_model"]) !== null);
  const source = qualified ?? external[0] ?? null;
  const snapshot = source?.snapshot ?? {};
  const lat = number(snapshot["source_lat"]);
  const lon = number(snapshot["source_lon"]);

  const current = qualifyBusiness({
    name: company.name,
    industry: company.industry,
    website: company.website,
    phone: company.phone,
    email: company.email,
    address: company.address,
    city: company.city,
    cityInferred: snapshot["basis_city"] === "search_area",
    countryCode: company.countryCode,
    location: lat !== null && lon !== null ? { lat, lon } : null,
    distanceKm: number(snapshot["qualification_distance_km"]),
    source: source
      ? { provider: source.provider, datasetId: text(snapshot["dataset_id"]), observedAt: text(snapshot["dataset_data_timestamp"]) ?? source.observedAt.toISOString() }
      : null,
  });

  const score = number(snapshot["qualification_score"]);
  const modelVersion = text(snapshot["qualification_model"]);
  const atDiscovery: DiscoverySnapshot | null = qualified && score !== null && modelVersion
    ? {
      modelVersion,
      score,
      confidence: text(snapshot["qualification_confidence"]),
      websiteStatus: text(snapshot["qualification_website_status"]),
      completenessPercent: number(snapshot["qualification_completeness_percent"]),
    }
    : null;

  return {
    current,
    atDiscovery,
    changedSinceDiscovery: atDiscovery !== null && (atDiscovery.modelVersion !== current.modelVersion || atDiscovery.score !== current.totalScore),
  };
}
