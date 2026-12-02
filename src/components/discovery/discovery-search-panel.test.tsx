import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchState } from "@/app/app/discover/search-state";
import { qualifyBusiness, type QualificationInput } from "@/modules/prospecting/qualification";
import type { DiscoveryCandidate, DiscoveryPreview } from "@/server/prospecting/discovery-search";

const searchCompaniesAction = vi.fn<(formData: FormData) => Promise<SearchState>>();
const saveDiscoveredCompanyAction = vi.fn();

vi.mock("@/app/app/discover/actions", () => ({
  searchCompaniesAction: (formData: FormData) => searchCompaniesAction(formData),
  saveDiscoveredCompanyAction: (token: string) => saveDiscoveredCompanyAction(token),
}));
vi.mock("@/app/app/crm/actions", () => ({
  addCrmContactAction: vi.fn(), addCrmNoteAction: vi.fn(), addCrmTaskAction: vi.fn(), changeDealStageAction: vi.fn(),
  completeCrmTaskAction: vi.fn(), createCrmLeadAction: vi.fn(), suppressCrmContactAction: vi.fn(), updateLeadDetailsAction: vi.fn(),
}));

import { DiscoverySearchPanel } from "./discovery-search-panel";

const countries = [
  { code: "ZA", name: "South Africa", regionLabel: "Province", cities: ["Cape Town", "Johannesburg"] },
  { code: "VN", name: "Vietnam", regionLabel: "Province or city", cities: ["Hanoi"] },
] as const;
const sources = [
  { id: "osm_extract", name: "OpenStreetMap extract (local)", dataKind: "local_dataset", countries: ["ZA"], region: false, keyword: true },
  { id: "fixture", name: "Synthetic test fixtures", dataKind: "synthetic_fixture", countries: ["ZA", "VN"], region: false, keyword: true },
] as const;
const industries = ["Restaurants & Cafés", "IT & Software Companies"];
const initial = { country: "ZA", city: "", industry: "", keyword: "" };

const qualification = (extra: Partial<QualificationInput> = {}) => qualifyBusiness({
  name: "Quán Phở", industry: "Restaurants & Cafés", website: null, phone: null, email: null, address: null, city: "Hanoi", countryCode: "VN", distanceKm: 1, source: { provider: "fixture" }, ...extra,
});
const candidate = (id: number, extra: Partial<DiscoveryCandidate> = {}): DiscoveryCandidate => ({
  token: `token-${id}`, externalId: `fixture/${id}`, name: `Quán Phở ${id} [FIXTURE]`, website: null, domain: `site-${id}.example.test`, phone: null, email: null,
  address: null, city: "Hanoi", region: "Hanoi", industry: "Restaurants & Cafés", countryCode: "VN", sourceUrl: null, existingCompanyId: null,
  existingBasis: null, qualification: qualification(), categories: ["amenity=restaurant"], distanceKm: 1, possibleDuplicates: [], ...extra,
});
const preview = (candidates: DiscoveryCandidate[], extra: Partial<DiscoveryPreview> = {}): DiscoveryPreview => ({
  providerId: "fixture", providerName: "Synthetic test fixtures", dataKind: "synthetic_fixture", attribution: "are synthetic local test fixtures",
  licenseName: "Synthetic data, not real businesses", licenseUrl: "#fixture-data-notice", coverageBasis: "Synthetic fixture data (not live)",
  query: { countryCode: "VN", city: "Hanoi", industry: "Restaurants & Cafés" }, candidates, nextCursor: null, ignoredFilters: [], skipped: 0,
  refinements: { phone: false, email: false, sort: "distance" }, totalMatches: null, scanned: null, scanTruncated: false, ...extra,
});

function renderPanel() {
  render(<DiscoverySearchPanel countries={countries} industries={industries} initial={initial} sources={sources} />);
}

async function submitSearch(country = "VN", city = "Hanoi") {
  fireEvent.change(screen.getByLabelText("Country"), { target: { value: country } });
  fireEvent.change(screen.getByLabelText("City"), { target: { value: city } });
  fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "Restaurants & Cafés" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

afterEach(cleanup);

beforeEach(() => {
  searchCompaniesAction.mockReset();
  saveDiscoveredCompanyAction.mockReset();
});

describe("DiscoverySearchPanel", () => {
  it("starts with a prompt, lists the configured sources and only offers filters the sources support", () => {
    renderPanel();
    expect(screen.getByText("Choose a country, enter a city and pick an industry to search.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Configured data sources" })).toHaveTextContent("Local dataset · South Africa");
    expect(screen.getByRole("list", { name: "Configured data sources" })).toHaveTextContent("Synthetic test data · South Africa, Vietnam");
    expect(screen.queryByLabelText(/Province/)).not.toBeInTheDocument();
    expect(screen.getByText(/filtering is not offered by the sources covering South Africa/)).toBeInTheDocument();
    expect(screen.getByLabelText("Business name keyword (optional)")).toBeInTheDocument();
  });

  it("warns before searching when no configured source covers the selected country", () => {
    render(<DiscoverySearchPanel countries={countries} industries={industries} initial={{ ...initial, country: "VN" }} sources={[sources[0]]} />);
    expect(screen.getByText("No data source is configured for Vietnam")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "ZA" } });
    expect(screen.queryByText("No data source is configured for Vietnam")).not.toBeInTheDocument();
  });

  it("shows results with a synthetic-data banner, the source, and honest paging", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([candidate(1), candidate(2)], { nextCursor: "next" }) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText("2 businesses shown · more available")).toBeInTheDocument();
    expect(screen.getByText("Synthetic test data", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText(/Source: Synthetic test fixtures/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Search results" }).querySelectorAll(":scope > li")).toHaveLength(2);
    const form = searchCompaniesAction.mock.calls[0]?.[0];
    expect(form?.get("country")).toBe("VN");
    expect(form?.get("city")).toBe("Hanoi");
  });

  it("loads more with the cursor and appends without duplicates", async () => {
    searchCompaniesAction
      .mockResolvedValueOnce({ status: "results", preview: preview([candidate(1), candidate(2)], { nextCursor: "page-2" }) })
      .mockResolvedValueOnce({ status: "results", preview: preview([candidate(2), candidate(3)]) });
    renderPanel();
    await submitSearch();
    fireEvent.click(await screen.findByRole("button", { name: "Load more results" }));
    expect(await screen.findByText("3 businesses shown")).toBeInTheDocument();
    expect(searchCompaniesAction.mock.calls[1]?.[0].get("cursor")).toBe("page-2");
    expect(screen.queryByRole("button", { name: "Load more results" })).not.toBeInTheDocument();
  });

  it("saves a company, then offers the company profile and a direct lead", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([candidate(1), candidate(2, { existingCompanyId: "99999999-9999-4999-8999-999999999999" })]) });
    saveDiscoveredCompanyAction.mockResolvedValueOnce({ status: "saved", companyId: "11111111-1111-4111-8111-111111111111", name: "Quán Phở 1 [FIXTURE]", created: true });
    renderPanel();
    await submitSearch();
    const results = await screen.findByRole("list", { name: "Search results" });
    expect(within(results).getByText("Already in workspace")).toBeInTheDocument();
    fireEvent.click(within(results).getByRole("button", { name: "Save Quán Phở 1 [FIXTURE] to workspace" }));
    await waitFor(() => expect(within(results).getByText("Saved to workspace")).toBeInTheDocument());
    expect(saveDiscoveredCompanyAction).toHaveBeenCalledWith("token-1");
    expect(within(results).getAllByRole("link", { name: "Open company" }).map((link) => link.getAttribute("href"))).toContain("/app/companies/11111111-1111-4111-8111-111111111111");
    expect(within(results).getAllByRole("button", { name: "Create lead" })).toHaveLength(2);
  });

  it("shows a failed save on the row without losing the result", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([candidate(1)]) });
    saveDiscoveredCompanyAction.mockResolvedValueOnce({ status: "error", message: "This search result has expired. Search again to save it." });
    renderPanel();
    await submitSearch();
    fireEvent.click(await screen.findByRole("button", { name: /^Save Quán Phở 1/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This search result has expired");
    expect(screen.getByRole("button", { name: /^Save Quán Phở 1/ })).toBeEnabled();
  });

  it("tells 'no matching businesses' apart from a coverage gap and from an unavailable source", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([]) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText("No matching businesses")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["unsupported_location", "No data source covers this location", "coverage gap, not an empty result"],
    ["provider_unavailable", "The data source is unavailable", "not a “no results” answer"],
    ["rate_limited", "Search limit reached", "Try again in about 42 seconds"],
    ["invalid", "Check your search", "Choose a supported country."],
    ["not_enabled", "External discovery is not enabled", "Import a CSV"],
  ] as const)("renders the %s state distinctly and shows no results", async (kind, title, text) => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "error", kind, message: kind === "invalid" ? "Choose a supported country." : "Source message.", ...(kind === "rate_limited" ? { retryAfterSeconds: 42 } : {}) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(document.body.textContent).toContain(text);
    expect(screen.queryByRole("list", { name: "Search results" })).not.toBeInTheDocument();
    expect(screen.queryByText("No matching businesses")).not.toBeInTheDocument();
  });

  it("explains partial results and filters a source ignored", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([candidate(1)], { skipped: 2, ignoredFilters: ["Province is not supported by Synthetic test fixtures and was ignored."] }) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText(/Partial results: 2 results were skipped/)).toBeInTheDocument();
    expect(screen.getByText(/was ignored\./)).toBeInTheDocument();
  });

  it("resets the form and clears results", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([candidate(1)]) });
    renderPanel();
    await submitSearch();
    await screen.findByRole("list", { name: "Search results" });
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.queryByRole("list", { name: "Search results" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("Country")).toHaveValue("ZA");
  });

  it("shows the lead score, missing data and an expandable explanation for each result", async () => {
    const scored = candidate(1, { qualification: qualification({ website: "not a url", phone: "+84 24 3825 1234" }) });
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([scored]) });
    renderPanel();
    await submitSearch();
    const score = await screen.findByLabelText(new RegExp(`Lead score ${scored.qualification.totalScore} out of 100`));
    expect(score).toBeInTheDocument();
    const summary = screen.getByRole("list", { name: "Qualification summary" });
    expect(summary).toHaveTextContent("Website: Invalid value");
    expect(summary).toHaveTextContent("Phone: Listed");
    expect(summary).toHaveTextContent("Email: Not listed");
    expect(screen.getByText(/Missing from source:.*Email/)).toBeInTheDocument();
    expect(screen.getByText(/Invalid in source: Website/)).toBeInTheDocument();
    expect(screen.getByText("Why this score")).toBeInTheDocument();
    expect(screen.getByText(/Website opportunity \d+\/30\./)).toBeInTheDocument();
    expect(screen.getByText(/no website was visited/)).toBeInTheDocument();
  });

  it("reports exact totals for a filtered search and says when the scan limit was reached", async () => {
    searchCompaniesAction.mockResolvedValueOnce({
      status: "results",
      preview: preview([candidate(1)], { totalMatches: 12, scanned: 5000, scanTruncated: true, nextCursor: "o:50", refinements: { phone: false, email: false, sort: "score", minScore: 40 } }),
    });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText("12 matching businesses · showing 1")).toBeInTheDocument();
    expect(screen.getByText(/Filtered from the 5000 businesses found for this search/)).toBeInTheDocument();
    expect(screen.getByText(/scan limit was reached/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Load more results" })).toBeInTheDocument();
  });

  it("explains when filters remove every result, rather than saying nothing was found", async () => {
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([], { totalMatches: 0, scanned: 80 }) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText(/None of the 80 businesses found for this search match your filters/)).toBeInTheDocument();
  });

  it("flags possible duplicates without merging and explains an exact source match", async () => {
    const duplicate = candidate(1, { possibleDuplicates: [{ companyId: "11111111-1111-4111-8111-111111111111", companyName: "Existing Pho", reason: "same_phone", explanation: "Existing Pho in this workspace lists the same phone number. This may be the same business. It was not merged automatically." }] });
    const known = candidate(2, { existingCompanyId: "22222222-2222-4222-8222-222222222222", existingBasis: "same_source" });
    searchCompaniesAction.mockResolvedValueOnce({ status: "results", preview: preview([duplicate, known]) });
    renderPanel();
    await submitSearch();
    expect(await screen.findByText(/lists the same phone number\. This may be the same business\. It was not merged automatically\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review Existing Pho" })).toHaveAttribute("href", "/app/companies/11111111-1111-4111-8111-111111111111");
    expect(screen.getByText("Saved earlier from this exact source record.")).toBeInTheDocument();
    expect(screen.getAllByText("Save company", { exact: false }).length).toBeGreaterThan(0);
  });

  it("sends the chosen filters and sort order with the search", async () => {
    searchCompaniesAction.mockResolvedValue({ status: "results", preview: preview([candidate(1)]) });
    render(<DiscoverySearchPanel categories={{ "Restaurants & Cafés": [{ value: "amenity=cafe", label: "Cafe" }] }} countries={countries} industries={industries} initial={initial} sources={sources} />);
    fireEvent.change(screen.getByLabelText("Website status"), { target: { value: "missing" } });
    fireEvent.change(screen.getByLabelText("Minimum score (0 to 100)"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "score" } });
    fireEvent.click(screen.getByLabelText("Has a valid phone number"));
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "VN" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Hanoi" } });
    fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "Restaurants & Cafés" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "amenity=cafe" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(searchCompaniesAction).toHaveBeenCalled());
    const sent = searchCompaniesAction.mock.calls[0]?.[0];
    expect(sent?.get("website")).toBe("missing");
    expect(sent?.get("minScore")).toBe("40");
    expect(sent?.get("sort")).toBe("score");
    expect(sent?.get("category")).toBe("amenity=cafe");
    expect(sent?.get("hasPhone")).toBe("on");
    expect(sent?.get("hasEmail")).toBeNull();
  });

  it("clears the refinement filters when the form is reset", () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("Website status"), { target: { value: "missing" } });
    fireEvent.click(screen.getByLabelText("Has a valid email"));
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByLabelText("Website status")).toHaveValue("");
    expect(screen.getByLabelText("Has a valid email")).not.toBeChecked();
    expect(screen.getByLabelText("Sort by")).toHaveValue("distance");
  });
});
