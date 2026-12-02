import { z } from "zod";
import { normalizePhone } from "@/modules/crm/validation";

/**
 * Deterministic, explainable qualification of a discovered business from fields a data source already supplied.
 * It makes no network request (no crawling, DNS or HTTP), predicts no revenue or intent, and uses no personal
 * characteristics. It is separate from `lead-v1` in `modules/scoring`, which scores evidence from a completed audit.
 */
export const QUALIFICATION_MODEL_VERSION = "discovery-q1";

export type WebsiteStatus = "present" | "missing" | "malformed" | "unknown";
export type FieldState = "valid" | "missing" | "invalid";
export type ConfidenceLevel = "high" | "medium" | "low";

export type WebsiteAssessment = Readonly<{
  status: WebsiteStatus;
  /** Normalised absolute URL. Only set when the status is "present". */
  url: string | null;
  domain: string | null;
  /** The listed address is a social or link-aggregator page rather than the business's own website. */
  socialProfileOnly: boolean;
  /** Plain-language reading of the status. "Missing" always means "not listed in this source", never "has no website". */
  note: string;
}>;

const SOCIAL_HOSTS = ["facebook.com", "fb.com", "fb.me", "instagram.com", "tiktok.com", "linkedin.com", "twitter.com", "x.com", "linktr.ee", "wa.me", "t.me"] as const;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/gu;
const emailSchema = z.email();

const cleanValue = (value: string | null | undefined): string => (value ?? "").normalize("NFC").replace(CONTROL_CHARACTERS, " ").trim();

const malformed = (note: string): WebsiteAssessment => ({ status: "malformed", url: null, domain: null, socialProfileOnly: false, note });

/**
 * Classifies a website value and normalises it safely. Absence is never treated as proof that no website exists:
 * `sourceCarriesWebsite` is false for sources that do not supply the field at all, which yields "unknown".
 */
export function classifyWebsite(raw: string | null | undefined, options: Readonly<{ sourceCarriesWebsite?: boolean }> = {}): WebsiteAssessment {
  const value = cleanValue(raw);
  if (!value) {
    return options.sourceCarriesWebsite === false
      ? { status: "unknown", url: null, domain: null, socialProfileOnly: false, note: "This source does not supply website information." }
      : { status: "missing", url: null, domain: null, socialProfileOnly: false, note: "No website is listed in this source. That does not prove the business has none." };
  }
  if (/[\s;,]/u.test(value)) return malformed("The listed value contains spaces or more than one address, so it was not used.");
  if (!/^https?:\/\//iu.test(value) && /^[a-z][a-z0-9+.-]*:(?!\d)/iu.test(value)) return malformed("The listed value uses a scheme other than http or https.");

  let url: URL;
  try {
    url = new URL(/^https?:\/\//iu.test(value) ? value : `https://${value.replace(/^\/\//u, "")}`);
  } catch {
    return malformed("The listed value is not a valid web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return malformed("The listed value uses a scheme other than http or https.");
  if (url.username && !url.password) return malformed("The listed value looks like an email address, not a website, so it was not used.");
  if (url.username || url.password) return malformed("The listed address contains embedded credentials, so it was not used.");
  const host = url.hostname.toLowerCase();
  if (!HOSTNAME.test(host)) return malformed("The listed host name is not a valid public domain.");

  url.hash = "";
  const domain = host.replace(/^www\./u, "");
  const socialProfileOnly = SOCIAL_HOSTS.some((social) => domain === social || domain.endsWith(`.${social}`));
  return {
    status: "present",
    url: url.toString(),
    domain,
    socialProfileOnly,
    note: socialProfileOnly ? "The listed address is a social or messaging page, not an own website." : "A website address is listed. Its quality has not been checked.",
  };
}

function firstListed(raw: string | null | undefined): string {
  return cleanValue(raw).split(";")[0]?.trim() ?? "";
}

export function classifyPhone(raw: string | null | undefined): FieldState {
  const value = firstListed(raw);
  if (!value) return "missing";
  return normalizePhone(value) ? "valid" : "invalid";
}

export function classifyEmail(raw: string | null | undefined): FieldState {
  const value = firstListed(raw);
  if (!value) return "missing";
  return emailSchema.safeParse(value).success ? "valid" : "invalid";
}

function classifyText(raw: string | null | undefined, minLength: number): FieldState {
  const value = cleanValue(raw);
  if (!value) return "missing";
  return value.length >= minLength ? "valid" : "invalid";
}

export type QualificationInput = Readonly<{
  name: string | null;
  industry: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  /** True when the city came from the search area rather than the source record. It then proves nothing about the business. */
  cityInferred?: boolean;
  countryCode: string | null;
  location?: Readonly<{ lat: number; lon: number }> | null;
  /** Distance in kilometres from the centre of the searched place, when the provider measured it. */
  distanceKm?: number | null;
  /** False for sources that never supply a website, so a blank is "unknown" rather than "missing". */
  sourceCarriesWebsite?: boolean;
  source?: Readonly<{ provider: string; datasetId?: string | null; observedAt?: string | null }> | null;
}>;

export type QualificationFactorKey = "website_opportunity" | "contact_accessibility" | "identity_completeness" | "industry_relevance" | "geographic_relevance" | "data_quality";

export type QualificationFactor = Readonly<{
  key: QualificationFactorKey;
  label: string;
  points: number;
  maxPoints: number;
  explanation: string;
}>;

export type QualificationBand = "strong" | "moderate" | "limited";

export type Qualification = Readonly<{
  modelVersion: typeof QUALIFICATION_MODEL_VERSION;
  totalScore: number;
  band: QualificationBand;
  factors: readonly QualificationFactor[];
  website: WebsiteAssessment;
  phone: FieldState;
  email: FieldState;
  address: FieldState;
  /** Whole percentage of the ten tracked fields that hold a valid value. */
  completenessPercent: number;
  /** Tracked fields with no value in the source. */
  missing: readonly string[];
  /** Tracked fields that have a value which failed validation. Distinct from missing. */
  invalid: readonly string[];
  confidence: Readonly<{ level: ConfidenceLevel; reasons: readonly string[] }>;
  /** Provenance of the record the result was computed from. */
  source: Readonly<{ provider: string | null; datasetId: string | null; observedAt: string | null }>;
}>;

/**
 * Initial model weights. They are defaults for the owner to tune, not market facts. `industryFit` reflects how much a
 * sector typically relies on its web presence (bookings, orders, enquiries); it says nothing about any one business.
 */
export type QualificationConfig = Readonly<{
  industryFit: Readonly<Record<string, number>>;
  defaultIndustryFit: number;
}>;

export const DEFAULT_QUALIFICATION_CONFIG: QualificationConfig = {
  industryFit: {
    "Hotels & Accommodation": 15,
    "Travel & Tourism Agencies": 15,
    "Retail & E-Commerce Prospects": 15,
    "Medical & Dental Practices": 14,
    "Real Estate Agencies": 14,
    "Restaurants & Cafés": 13,
    "Beauty & Wellness": 13,
    "Legal & Accounting Services": 12,
    "Automotive Businesses": 11,
    "Construction & Engineering": 10,
    "IT & Software Companies": 8,
  },
  defaultIndustryFit: 6,
};

const MAX = { website: 30, contact: 20, identity: 15, industry: 15, geography: 10, quality: 10 } as const;
/** Points a website status can earn. The ceiling is below 30 because audit evidence, not a blank field, must earn the rest. */
const WEBSITE_POINTS: Readonly<Record<WebsiteStatus, number>> = { missing: 22, malformed: 14, unknown: 8, present: 6 };
const SOCIAL_ONLY_WEBSITE_POINTS = 26;

function distancePoints(distanceKm: number): number {
  if (distanceKm <= 2) return MAX.geography;
  if (distanceKm <= 5) return 8;
  if (distanceKm <= 10) return 6;
  if (distanceKm <= 25) return 4;
  return 2;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function bandFor(score: number): QualificationBand {
  if (score >= 70) return "strong";
  if (score >= 50) return "moderate";
  return "limited";
}

/** Scores one business from 0 to 100 with a per-factor explanation. The same input always gives the same result. */
export function qualifyBusiness(input: QualificationInput, config: QualificationConfig = DEFAULT_QUALIFICATION_CONFIG): Qualification {
  const website = classifyWebsite(input.website, input.sourceCarriesWebsite === undefined ? {} : { sourceCarriesWebsite: input.sourceCarriesWebsite });
  const phone = classifyPhone(input.phone);
  const email = classifyEmail(input.email);
  const address = classifyText(input.address, 5);
  const name = classifyText(input.name, 1);
  const industry = classifyText(input.industry, 2);
  const city = classifyText(input.city, 2);
  const country: FieldState = /^[A-Z]{2}$/u.test(input.countryCode ?? "") ? "valid" : classifyText(input.countryCode, 2) === "missing" ? "missing" : "invalid";
  const location = input.location ?? null;
  const coordinates: FieldState = !location ? "missing"
    : Number.isFinite(location.lat) && Number.isFinite(location.lon) && Math.abs(location.lat) <= 90 && Math.abs(location.lon) <= 180 ? "valid" : "invalid";
  const provider = input.source?.provider ?? null;
  const datasetId = input.source?.datasetId ?? null;
  const observedAt = input.source?.observedAt ?? null;
  const sourceState: FieldState = provider ? "valid" : "missing";
  const websiteField: FieldState = website.status === "present" ? "valid" : website.status === "malformed" ? "invalid" : "missing";

  const tracked: ReadonlyArray<readonly [string, FieldState]> = [
    ["Business name", name], ["Industry", industry], ["Website", websiteField], ["Phone", phone], ["Email", email],
    ["Address", address], ["City", city], ["Country", country], ["Coordinates", coordinates], ["Source", sourceState],
  ];
  const missing = tracked.filter(([, state]) => state === "missing").map(([label]) => label);
  const invalid = tracked.filter(([, state]) => state === "invalid").map(([label]) => label);
  const completenessPercent = Math.round((tracked.filter(([, state]) => state === "valid").length / tracked.length) * 100);

  const websitePoints = website.status === "present" && website.socialProfileOnly ? SOCIAL_ONLY_WEBSITE_POINTS : WEBSITE_POINTS[website.status];
  const contactPoints = (email === "valid" ? 9 : 0) + (phone === "valid" ? 9 : 0) + (address === "valid" ? 2 : 0);
  const identityPoints = (name === "valid" ? 5 : 0) + (industry === "valid" ? 3 : 0) + (address === "valid" ? 3 : 0) + (city === "valid" ? 2 : 0) + (coordinates === "valid" ? 2 : 0);
  const fit = input.industry ? config.industryFit[input.industry] : undefined;
  const industryPoints = clamp(fit ?? config.defaultIndustryFit, 0, MAX.industry);
  const hasDistance = typeof input.distanceKm === "number" && Number.isFinite(input.distanceKm) && input.distanceKm >= 0;
  const geographyPoints = hasDistance ? distancePoints(input.distanceKm as number)
    : city === "valid" ? (input.cityInferred ? 3 : 6) : 0;
  const provenancePoints = provider ? (datasetId || observedAt ? 3 : 2) : 0;
  const formatPoints = clamp(3 - invalid.length, 0, 3);
  const completenessPoints = Math.round((completenessPercent / 100) * 4);
  const qualityPoints = provenancePoints + formatPoints + completenessPoints;

  const contactParts = [
    email === "valid" ? "a valid email (+9)" : email === "invalid" ? "an email that failed validation (+0)" : "no email listed (+0)",
    phone === "valid" ? "a valid phone number (+9)" : phone === "invalid" ? "a phone number that failed validation (+0)" : "no phone listed (+0)",
    address === "valid" ? "an address (+2)" : "no usable address (+0)",
  ];
  const factors: QualificationFactor[] = [
    {
      key: "website_opportunity", label: "Website opportunity", points: websitePoints, maxPoints: MAX.website,
      explanation: `${website.note} Scored ${websitePoints} of ${MAX.website}; the remainder is reserved for audit-verified website need, which this model never assumes.`,
    },
    { key: "contact_accessibility", label: "Contact accessibility", points: contactPoints, maxPoints: MAX.contact, explanation: `Source lists ${contactParts.join(", ")}.` },
    {
      key: "identity_completeness", label: "Business identity", points: identityPoints, maxPoints: MAX.identity,
      explanation: `Name, industry, address, city and coordinates are worth 5, 3, 3, 2 and 2; ${identityPoints} of ${MAX.identity} are present and valid.`,
    },
    {
      key: "industry_relevance", label: "Industry relevance", points: industryPoints, maxPoints: MAX.industry,
      explanation: fit === undefined
        ? `${input.industry ?? "No industry"} has no configured weight, so the default of ${config.defaultIndustryFit} applies. This reflects typical reliance on a web presence, not this business.`
        : `${input.industry} is weighted ${fit} of ${MAX.industry} for typical reliance on a web presence (bookings, orders, enquiries).`,
    },
    {
      key: "geographic_relevance", label: "Geographic relevance", points: geographyPoints, maxPoints: MAX.geography,
      explanation: hasDistance ? `Located ${(input.distanceKm as number).toFixed(1)} km from the centre of the searched place.`
        : city === "valid" ? (input.cityInferred ? "The city comes from the search area, not the record, so it earns reduced credit." : "The record names its own city; no distance was measured.")
        : "No city or distance is available.",
    },
    {
      key: "data_quality", label: "Data quality", points: qualityPoints, maxPoints: MAX.quality,
      explanation: `Provenance ${provenancePoints}/3, valid formats ${formatPoints}/3, completeness ${completenessPoints}/4 (${completenessPercent}% of tracked fields).`,
    },
  ];
  const totalScore = clamp(factors.reduce((total, factor) => total + factor.points, 0), 0, 100);

  const level: ConfidenceLevel = provider && completenessPercent >= 70 && invalid.length === 0 ? "high"
    : provider && completenessPercent >= 40 ? "medium" : "low";
  const reasons = [
    `${completenessPercent}% of tracked fields hold a valid value.`,
    invalid.length > 0 ? `Invalid values: ${invalid.join(", ")}.` : "No invalid values.",
    provider ? "The record's source is recorded." : "The record has no recorded source.",
  ];

  return {
    modelVersion: QUALIFICATION_MODEL_VERSION,
    totalScore,
    band: bandFor(totalScore),
    factors,
    website,
    phone,
    email,
    address,
    completenessPercent,
    missing,
    invalid,
    confidence: { level, reasons },
    source: { provider, datasetId, observedAt },
  };
}
