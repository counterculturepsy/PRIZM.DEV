import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateOpportunities } from "@/modules/opportunities/generator";
import { analyzeWebsiteSnapshot } from "./analyzer";
import { isRobotsAllowed } from "./robots";
import { normalizeAuditUrl } from "./url-policy";
import type { AuditSnapshot } from "./types";

const root = path.join(process.cwd(), "fixtures", "audit-site");
const read = (name: string) => readFileSync(path.join(root, name));
const html = read("index.html");
const FIXTURE_URL = "https://prizm-audit-fixture.vercel.app/";

/** What Vercel static hosting returns for this site: the fixture's own X-Robots-Tag and no security headers. */
function snapshot(overrides: Partial<AuditSnapshot> = {}): AuditSnapshot {
  return {
    requestedUrl: FIXTURE_URL,
    finalUrl: FIXTURE_URL,
    status: 200,
    contentType: "text/html; charset=utf-8",
    headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow" },
    body: html,
    responseBytes: html.length,
    durationMs: 40,
    observedAt: new Date("2026-11-16T10:00:00Z"),
    robotsAllowed: true,
    ...overrides,
  };
}

describe("synthetic audit fixture site", () => {
  it("produces exactly the three documented header findings and a score of 88", () => {
    const analysis = analyzeWebsiteSnapshot(snapshot());
    expect(analysis.findings.map((item) => item.code).sort()).toEqual([
      "security.csp_missing", "security.framing_policy_missing", "security.nosniff_missing",
    ]);
    expect(analysis.score).toBe(88);
    expect(analysis.title).toBe("PRIZM.DEV Synthetic Audit Fixture Page");
  });

  it("yields exactly one security opportunity from those findings", () => {
    const { findings } = analyzeWebsiteSnapshot(snapshot());
    const opportunities = generateOpportunities(findings.map((item, index) => ({ id: `f${index}`, category: item.category, confidence: item.confidence })));
    expect(opportunities).toHaveLength(1);
    expect(opportunities[0]?.type).toBe("security_hardening");
    expect(opportunities[0]?.sourceFindingIds).toHaveLength(3);
  });

  it("would add findings if any security header were served, so vercel.json must not add them", () => {
    const withHeaders = analyzeWebsiteSnapshot(snapshot({ headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'", "x-content-type-options": "nosniff", "x-frame-options": "DENY" } }));
    expect(withHeaders.findings).toHaveLength(0);
    const config = JSON.parse(read("vercel.json").toString("utf8")) as { headers: { headers: { key: string }[] }[] };
    const keys = config.headers.flatMap((rule) => rule.headers.map((header) => header.key.toLowerCase()));
    expect(keys).toEqual(["x-robots-tag"]);
  });

  it("is a bounded, self-contained, non-sensitive page", () => {
    const text = html.toString("utf8");
    expect(text).not.toMatch(/<script|<form|<input|<img|<iframe|<video|<audio|<link[^>]+stylesheet|@import|url\(/i);
    expect(text.match(/https?:\/\/[^\s"'<>)]+/g)?.every((url) => url.startsWith("https://prizm-audit-fixture.vercel.app"))).toBe(true);
    expect(text).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}|\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b|password|secret|token|api[_-]?key/i);
    expect(html.length).toBeLessThan(5_000);
  });

  it("uses a URL the audit policy accepts as a plain public HTTPS origin", () => {
    expect(normalizeAuditUrl(FIXTURE_URL).origin).toBe("https://prizm-audit-fixture.vercel.app");
  });

  it("allows only the prizmdev crawler in robots.txt", () => {
    const robots = read("robots.txt").toString("utf8");
    const url = new URL(FIXTURE_URL);
    expect(isRobotsAllowed(robots, url, "prizmdev")).toBe(true);
    expect(isRobotsAllowed(robots, url, "otherbot")).toBe(false);
  });
});
