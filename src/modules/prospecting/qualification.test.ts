import { describe, expect, it } from "vitest";
import {
  classifyEmail,
  classifyPhone,
  classifyWebsite,
  DEFAULT_QUALIFICATION_CONFIG,
  QUALIFICATION_MODEL_VERSION,
  qualifyBusiness,
  type QualificationInput,
} from "./qualification";

const FULL: QualificationInput = {
  name: "Quán Cà Phê Hà Nội",
  industry: "Restaurants & Cafés",
  website: "https://quancaphe.vn",
  phone: "+84 24 3825 1234",
  email: "info@quancaphe.vn",
  address: "12 Phố Huế, Hai Bà Trưng",
  city: "Hà Nội",
  countryCode: "VN",
  location: { lat: 21.0245, lon: 105.8412 },
  distanceKm: 1,
  source: { provider: "osm_extract", datasetId: "829e8fc8-0000-4000-8000-000000000000", observedAt: "2026-11-21T21:20:51.000Z" },
};

const MINIMAL: QualificationInput = { name: "Corner Shop", industry: null, website: null, phone: null, email: null, address: null, city: null, countryCode: "ZA" };

describe("classifyWebsite", () => {
  it("normalises a bare domain to https and strips fragments and www from the domain", () => {
    expect(classifyWebsite("example.com")).toMatchObject({ status: "present", url: "https://example.com/", domain: "example.com", socialProfileOnly: false });
    expect(classifyWebsite("HTTP://WWW.Example.COM/Path?q=1#frag")).toMatchObject({ status: "present", url: "http://www.example.com/Path?q=1", domain: "example.com" });
    expect(classifyWebsite("example.com:8080")).toMatchObject({ status: "present", url: "https://example.com:8080/" });
  });

  it("accepts an internationalised Vietnamese domain as its ASCII form", () => {
    const result = classifyWebsite("https://nhàhàng.vn");
    expect(result.status).toBe("present");
    expect(result.domain?.startsWith("xn--")).toBe(true);
  });

  it("flags social and messaging pages as not an own website", () => {
    expect(classifyWebsite("facebook.com/somebusiness")).toMatchObject({ status: "present", socialProfileOnly: true });
    expect(classifyWebsite("https://www.instagram.com/shop")).toMatchObject({ status: "present", socialProfileOnly: true });
    expect(classifyWebsite("https://notfacebook.com")).toMatchObject({ socialProfileOnly: false });
  });

  it("reports unsafe or unusable values as malformed and never returns a URL for them", () => {
    for (const value of ["javascript:alert(1)", "mailto:a@example.com", "not a url", "a.com; b.com", "http://user:pw@example.com", "localhost", "192.168.0.1", "http://exa_mple.com", "ftp://example.com"]) {
      const result = classifyWebsite(value);
      expect(result.status, value).toBe("malformed");
      expect(result.url).toBeNull();
    }
  });

  it("explains an email address typed into the website field instead of calling it credentials", () => {
    expect(classifyWebsite("http://name@gmail.com").note).toContain("looks like an email address");
    expect(classifyWebsite("name@gmail.com").status).toBe("malformed");
    expect(classifyWebsite("http://user:pw@example.com").note).toContain("embedded credentials");
  });

  it("separates missing from unknown and never claims the business has no website", () => {
    expect(classifyWebsite("")).toMatchObject({ status: "missing" });
    expect(classifyWebsite("   ")).toMatchObject({ status: "missing" });
    expect(classifyWebsite(null, { sourceCarriesWebsite: false })).toMatchObject({ status: "unknown" });
    expect(classifyWebsite(null).note).toContain("does not prove");
  });
});

describe("classifyPhone and classifyEmail", () => {
  it("distinguishes missing from invalid", () => {
    expect(classifyPhone("+84 24 3825 1234")).toBe("valid");
    expect(classifyPhone("+27 21 555 0100; +27 82 555 0101")).toBe("valid");
    expect(classifyPhone("12")).toBe("invalid");
    expect(classifyPhone("")).toBe("missing");
    expect(classifyEmail("info@quancaphe.vn")).toBe("valid");
    expect(classifyEmail("not-an-email")).toBe("invalid");
    expect(classifyEmail(null)).toBe("missing");
  });
});

describe("qualifyBusiness", () => {
  it("scores a complete nearby Vietnamese record with a factor-by-factor breakdown", () => {
    const result = qualifyBusiness(FULL);
    expect(result.modelVersion).toBe(QUALIFICATION_MODEL_VERSION);
    expect(Object.fromEntries(result.factors.map((factor) => [factor.key, factor.points]))).toEqual({
      website_opportunity: 6, contact_accessibility: 20, identity_completeness: 15, industry_relevance: 13, geographic_relevance: 10, data_quality: 10,
    });
    expect(result.totalScore).toBe(74);
    expect(result.band).toBe("strong");
    expect(result.completenessPercent).toBe(100);
    expect(result.missing).toEqual([]);
    expect(result.invalid).toEqual([]);
    expect(result.confidence.level).toBe("high");
    expect(result.source).toEqual({ provider: "osm_extract", datasetId: FULL.source?.datasetId, observedAt: FULL.source?.observedAt });
  });

  it("does not let a missing website alone make a strong lead", () => {
    const result = qualifyBusiness(MINIMAL);
    expect(result.website.status).toBe("missing");
    expect(result.factors[0]).toMatchObject({ key: "website_opportunity", points: 22 });
    expect(result.totalScore).toBe(37);
    expect(result.band).toBe("limited");
    expect(result.confidence.level).toBe("low");
    expect(result.missing).toEqual(["Industry", "Website", "Phone", "Email", "Address", "City", "Coordinates", "Source"]);
  });

  it("keeps every factor within its maximum and the total within 0 to 100", () => {
    for (const input of [FULL, MINIMAL, { ...FULL, website: "https://facebook.com/x", distanceKm: 0 }]) {
      const result = qualifyBusiness(input);
      for (const factor of result.factors) {
        expect(factor.points).toBeGreaterThanOrEqual(0);
        expect(factor.points).toBeLessThanOrEqual(factor.maxPoints);
      }
      expect(result.factors.reduce((sum, factor) => sum + factor.maxPoints, 0)).toBe(100);
      expect(result.totalScore).toBeGreaterThanOrEqual(0);
      expect(result.totalScore).toBeLessThanOrEqual(100);
    }
  });

  it("is deterministic for identical input", () => {
    expect(JSON.stringify(qualifyBusiness(FULL))).toBe(JSON.stringify(qualifyBusiness({ ...FULL })));
  });

  it("treats invalid values as invalid, not missing, and lowers the format score", () => {
    const result = qualifyBusiness({ ...FULL, website: "not a url", phone: "12", email: "nope" });
    expect(result.invalid).toEqual(["Website", "Phone", "Email"]);
    expect(result.missing).toEqual([]);
    expect(result.website.status).toBe("malformed");
    expect(result.factors.find((factor) => factor.key === "contact_accessibility")?.points).toBe(2);
    expect(result.confidence.level).toBe("medium");
  });

  it("scores geography by distance bands and gives less credit to an inferred city", () => {
    const geography = (distanceKm: number) => qualifyBusiness({ ...FULL, distanceKm }).factors.find((factor) => factor.key === "geographic_relevance")?.points;
    expect([geography(0), geography(2), geography(2.01), geography(5), geography(10), geography(10.01), geography(25), geography(25.01)]).toEqual([10, 10, 8, 8, 6, 4, 4, 2]);
    const withoutDistance = { ...FULL, distanceKm: null };
    const pointsFor = (cityInferred: boolean) => qualifyBusiness({ ...withoutDistance, cityInferred }).factors.find((factor) => factor.key === "geographic_relevance")?.points;
    expect(pointsFor(false)).toBe(6);
    expect(pointsFor(true)).toBe(3);
  });

  it("scores a social-only web presence above a missing website but below the 30-point ceiling", () => {
    const social = qualifyBusiness({ ...FULL, website: "facebook.com/quancaphe" }).factors[0];
    expect(social?.points).toBe(26);
    expect(social?.points).toBeLessThan(30);
  });

  it("uses configurable industry weights and a default for unknown industries", () => {
    const tuned = qualifyBusiness(FULL, { ...DEFAULT_QUALIFICATION_CONFIG, industryFit: { "Restaurants & Cafés": 5 } });
    expect(tuned.factors.find((factor) => factor.key === "industry_relevance")?.points).toBe(5);
    const unknown = qualifyBusiness({ ...FULL, industry: "Underwater Basket Weaving" });
    expect(unknown.factors.find((factor) => factor.key === "industry_relevance")?.points).toBe(DEFAULT_QUALIFICATION_CONFIG.defaultIndustryFit);
  });

  it("handles decomposed Vietnamese text the same as composed text", () => {
    const composed = qualifyBusiness(FULL);
    const decomposed = qualifyBusiness({ ...FULL, name: FULL.name?.normalize("NFD") ?? null, city: "Hà Nội".normalize("NFD"), address: FULL.address?.normalize("NFD") ?? null });
    expect(decomposed.totalScore).toBe(composed.totalScore);
    expect(decomposed.missing).toEqual([]);
  });

  it("marks a source without website data as unknown rather than missing", () => {
    const result = qualifyBusiness({ ...MINIMAL, sourceCarriesWebsite: false });
    expect(result.website.status).toBe("unknown");
    expect(result.factors[0]?.points).toBe(8);
  });
});
