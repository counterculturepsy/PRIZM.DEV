import { z } from "zod";
import { DiscoveryProviderError } from "./providers";
import type { Qualification, WebsiteStatus } from "./qualification";

export const WEBSITE_FILTERS = ["present", "missing", "malformed", "unknown"] as const satisfies readonly WebsiteStatus[];
export const SORT_OPTIONS = ["distance", "score", "completeness"] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

/** Post-search narrowing and ordering of Discovery results. Everything here is computed from fields already returned. */
export type Refinements = Readonly<{
  website?: WebsiteStatus;
  /** Keep only businesses whose phone number passed validation. */
  phone: boolean;
  /** Keep only businesses whose email passed validation. */
  email: boolean;
  minScore?: number;
  /** A source category tag from the searched industry, for example `amenity=cafe`. */
  category?: string;
  sort: SortOption;
}>;

const refinementSchema = z.object({
  website: z.enum(WEBSITE_FILTERS).optional(),
  phone: z.literal("on").optional(),
  email: z.literal("on").optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  category: z.string().trim().regex(/^[a-z_:]{1,40}=[a-z0-9_]{1,60}$/u).optional(),
  sort: z.enum(SORT_OPTIONS).optional(),
});

/** Validates raw form values. Anything unrecognised is rejected rather than silently ignored. */
export function parseRefinements(raw: unknown): Refinements {
  const parsed = refinementSchema.safeParse(raw ?? {});
  if (!parsed.success) throw new DiscoveryProviderError("invalid_query", "Check the filters: the website, contact, category, minimum score or sort value is not valid.");
  const { website, phone, email, minScore, category, sort } = parsed.data;
  return {
    ...(website ? { website } : {}),
    phone: phone === "on",
    email: email === "on",
    ...(minScore !== undefined ? { minScore } : {}),
    ...(category ? { category } : {}),
    sort: sort ?? "distance",
  };
}

/** A search is refined when any filter is set or the order is not the provider's natural distance order. */
export function isRefined(refinements: Refinements): boolean {
  return refinements.website !== undefined || refinements.phone || refinements.email
    || refinements.minScore !== undefined || refinements.category !== undefined || refinements.sort !== "distance";
}

export type Rankable = Readonly<{
  externalId: string;
  qualification: Qualification;
  categories: readonly string[];
  distanceKm: number | null;
}>;

export function matchesRefinements(item: Rankable, refinements: Refinements): boolean {
  const { qualification } = item;
  if (refinements.website && qualification.website.status !== refinements.website) return false;
  if (refinements.phone && qualification.phone !== "valid") return false;
  if (refinements.email && qualification.email !== "valid") return false;
  if (refinements.minScore !== undefined && qualification.totalScore < refinements.minScore) return false;
  if (refinements.category && !item.categories.includes(refinements.category)) return false;
  return true;
}

const byDistance = (a: Rankable, b: Rankable) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY);
const byId = (a: Rankable, b: Rankable) => (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0);

/** Orders results deterministically: ties always fall through to distance and then the source id, so paging is stable. */
export function sortRankable<T extends Rankable>(items: readonly T[], sort: SortOption): T[] {
  const comparator: (a: T, b: T) => number = sort === "score"
    ? (a, b) => b.qualification.totalScore - a.qualification.totalScore || b.qualification.completenessPercent - a.qualification.completenessPercent || byDistance(a, b) || byId(a, b)
    : sort === "completeness"
      ? (a, b) => b.qualification.completenessPercent - a.qualification.completenessPercent || b.qualification.totalScore - a.qualification.totalScore || byDistance(a, b) || byId(a, b)
      : (a, b) => byDistance(a, b) || byId(a, b);
  return items.toSorted(comparator);
}

const OFFSET_CURSOR = /^o:(\d{1,6})$/u;

export const encodeOffsetCursor = (offset: number): string => `o:${offset}`;

export function isOffsetCursor(cursor: string | undefined): boolean {
  return cursor !== undefined && OFFSET_CURSOR.test(cursor);
}

export function decodeOffsetCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  const match = OFFSET_CURSOR.exec(cursor);
  if (!match?.[1]) throw new DiscoveryProviderError("invalid_query", "The page marker is not valid. Start the search again.");
  return Number(match[1]);
}

export function paginate<T>(items: readonly T[], offset: number, size: number): Readonly<{ page: readonly T[]; nextCursor: string | null }> {
  const page = items.slice(offset, offset + size);
  return { page, nextCursor: offset + size < items.length ? encodeOffsetCursor(offset + size) : null };
}
