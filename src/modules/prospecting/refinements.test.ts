import { describe, expect, it } from "vitest";
import { qualifyBusiness } from "./qualification";
import {
  decodeOffsetCursor,
  isOffsetCursor,
  isRefined,
  matchesRefinements,
  paginate,
  parseRefinements,
  sortRankable,
  type Rankable,
} from "./refinements";

const item = (externalId: string, extra: Partial<Parameters<typeof qualifyBusiness>[0]> = {}, distanceKm: number | null = null, categories: readonly string[] = []): Rankable => ({
  externalId,
  distanceKm,
  categories,
  qualification: qualifyBusiness({ name: externalId, industry: "Restaurants & Cafés", website: null, phone: null, email: null, address: null, city: "Hà Nội", countryCode: "VN", source: { provider: "osm_extract" }, ...extra }),
});

describe("parseRefinements", () => {
  it("defaults to no filters and the natural distance order", () => {
    const parsed = parseRefinements({});
    expect(parsed).toEqual({ phone: false, email: false, sort: "distance" });
    expect(isRefined(parsed)).toBe(false);
  });

  it("accepts every supported filter", () => {
    const parsed = parseRefinements({ website: "missing", phone: "on", email: "on", minScore: "40", category: "amenity=fast_food", sort: "score" });
    expect(parsed).toEqual({ website: "missing", phone: true, email: true, minScore: 40, category: "amenity=fast_food", sort: "score" });
    expect(isRefined(parsed)).toBe(true);
  });

  it("rejects unknown or out-of-range values instead of ignoring them", () => {
    for (const bad of [{ website: "yes" }, { minScore: "-1" }, { minScore: "101" }, { minScore: "4.5" }, { sort: "random" }, { category: "amenity = x" }, { phone: "true" }]) {
      expect(() => parseRefinements(bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("matchesRefinements and sortRankable", () => {
  const rows = [
    item("c", { website: "https://c.example.test", phone: "+84 24 3825 1234" }, 3, ["amenity=cafe"]),
    item("a", { phone: "+84 24 3825 1111", email: "a@example.vn" }, 1, ["amenity=restaurant"]),
    item("b", {}, 2, ["amenity=bar"]),
  ];

  it("applies every filter together", () => {
    expect(rows.filter((row) => matchesRefinements(row, parseRefinements({ website: "missing" }))).map((row) => row.externalId)).toEqual(["a", "b"]);
    expect(rows.filter((row) => matchesRefinements(row, parseRefinements({ phone: "on", email: "on" }))).map((row) => row.externalId)).toEqual(["a"]);
    expect(rows.filter((row) => matchesRefinements(row, parseRefinements({ category: "amenity=bar" }))).map((row) => row.externalId)).toEqual(["b"]);
  });

  it("orders by distance, score or completeness with stable ties", () => {
    expect(sortRankable(rows, "distance").map((row) => row.externalId)).toEqual(["a", "b", "c"]);
    const byScore = sortRankable(rows, "score").map((row) => row.qualification.totalScore);
    expect(byScore).toEqual(byScore.toSorted((x, y) => y - x));
    const byCompleteness = sortRankable(rows, "completeness").map((row) => row.qualification.completenessPercent);
    expect(byCompleteness).toEqual(byCompleteness.toSorted((x, y) => y - x));
    const tied = [item("z", {}, 1), item("y", {}, 1)];
    expect(sortRankable(tied, "score").map((row) => row.externalId)).toEqual(["y", "z"]);
  });

  it("puts records without a distance last when sorting by distance", () => {
    expect(sortRankable([item("n", {}, null), item("m", {}, 5)], "distance").map((row) => row.externalId)).toEqual(["m", "n"]);
  });
});

describe("offset paging", () => {
  it("returns every item exactly once across pages and no cursor after the last", () => {
    const items = Array.from({ length: 7 }, (_, index) => index);
    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const { page, nextCursor } = paginate(items, decodeOffsetCursor(cursor), 3);
      seen.push(...page);
      cursor = nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(items);
    expect(paginate(items, 6, 3).nextCursor).toBeNull();
  });

  it("recognises only offset cursors and rejects malformed ones", () => {
    expect(isOffsetCursor("o:50")).toBe(true);
    expect(isOffsetCursor("eyJkIjoxfQ")).toBe(false);
    expect(isOffsetCursor(undefined)).toBe(false);
    expect(decodeOffsetCursor(undefined)).toBe(0);
    expect(() => decodeOffsetCursor("o:-1")).toThrow();
    expect(() => decodeOffsetCursor("garbage")).toThrow();
  });
});
