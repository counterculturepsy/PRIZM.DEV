import { Card } from "@/components/ui/card";
import type { StoredQualification } from "@/modules/prospecting/company-qualification";

const BAND_STYLE = {
  strong: "bg-emerald-500/15 text-emerald-300",
  moderate: "bg-amber-500/15 text-amber-300",
  limited: "bg-muted text-muted-foreground",
} as const;

const WEBSITE_TEXT = { present: "Listed", missing: "Not listed in the source", malformed: "Listed value is invalid", unknown: "Unknown" } as const;

/** Server-rendered qualification summary for a saved company or lead. It reads only; it never changes CRM data. */
export function QualificationCard({ qualification, heading = "Lead qualification" }: Readonly<{ qualification: StoredQualification; heading?: string }>) {
  const { current, atDiscovery, changedSinceDiscovery } = qualification;
  const websiteText = current.website.status === "present" && current.website.socialProfileOnly ? "Social page only" : WEBSITE_TEXT[current.website.status];
  return <Card className="mt-6 p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{heading}</h2>
      <span aria-label={`Lead score ${current.totalScore} out of 100, ${current.band} fit`} className={`rounded-full px-3 py-1 text-sm font-semibold ${BAND_STYLE[current.band]}`}>{current.totalScore}<span className="text-xs font-normal opacity-75">/100</span></span>
    </div>
    <p className="mt-2 text-sm text-muted-foreground">
      Model {current.modelVersion}, recalculated from the current company record, so your edits are reflected. Qualification only: it does not predict revenue, conversion or buying intent, and no website was visited.
    </p>
    {atDiscovery
      ? <p className="mt-2 text-xs text-muted-foreground">At discovery this scored {atDiscovery.score}/100 under model {atDiscovery.modelVersion}{atDiscovery.confidence ? ` with ${atDiscovery.confidence} confidence` : ""}.{changedSinceDiscovery ? " It differs now because the company record or the model changed since then." : ""}</p>
      : <p className="mt-2 text-xs text-muted-foreground">This company was not saved from Discovery, so there is no score from discovery time to compare.</p>}
    <ul aria-label="Qualification summary" className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
      <li className="rounded-full border border-border px-2.5 py-1">Website: {websiteText}</li>
      <li className="rounded-full border border-border px-2.5 py-1">Phone: {current.phone === "valid" ? "Listed" : current.phone === "invalid" ? "Invalid value" : "Not listed"}</li>
      <li className="rounded-full border border-border px-2.5 py-1">Email: {current.email === "valid" ? "Listed" : current.email === "invalid" ? "Invalid value" : "Not listed"}</li>
      <li className="rounded-full border border-border px-2.5 py-1">{current.completenessPercent}% complete</li>
      <li className="rounded-full border border-border px-2.5 py-1">Confidence: {current.confidence.level}</li>
    </ul>
    {current.missing.length > 0 ? <p className="mt-3 text-xs text-muted-foreground">Missing: {current.missing.join(", ")}</p> : null}
    {current.invalid.length > 0 ? <p className="mt-1 text-xs text-destructive">Invalid: {current.invalid.join(", ")}</p> : null}
    <details className="mt-4">
      <summary className="min-h-8 cursor-pointer text-sm text-primary">Why this score</summary>
      <ul className="mt-3 grid gap-2 text-xs leading-5 text-muted-foreground">
        {current.factors.map((factor) => <li key={factor.key}><strong className="text-foreground">{factor.label} {factor.points}/{factor.maxPoints}.</strong> {factor.explanation}</li>)}
      </ul>
    </details>
  </Card>;
}
