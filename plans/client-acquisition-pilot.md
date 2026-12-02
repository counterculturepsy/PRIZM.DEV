# Client-acquisition pilot: preparation (Phase 1)

Status: PROPOSAL for owner review, prepared 2026-10-27. Nothing here has been executed. No business was contacted, audited, imported or modified, and no database table changed. The candidate list is in `plans/client-acquisition-pilot-shortlist.md`.

## 1. Current-state verification (read-only, checked 2026-10-27)

Baseline: `D:\HOAX1G\OSM-Data\work\snapshots\before-pilot-prep.txt` (row count and content hash for all 47 tables), identical to the last verified snapshot `final-seven-save.txt`.

| Area | Verified state |
|---|---|
| Services | 16 services, **all 16 populated** with approved descriptions and features (the final seven were saved earlier today; they are not provisional). No service has a price. |
| Service mappings | 5 rows, **0 preferred**: accessibility_remediation, mobile_experience, performance_optimization -> Website Redesign & Modernisation; security_hardening -> Ongoing Maintenance & Technical Support; website_improvement -> Custom Website Design & Development. `seo_improvement` is unmapped. Technical Remediation is not mapped to anything. No recommendation is shown anywhere. |
| Workspace | 1 workspace, 1 user, 1 member, 1 ideal-customer profile. |
| Companies in the workspace | 17: 15 discovered from the local OSM extract (all Real Estate Agencies near Stellenbosch, 7 with a website) and 2 owner-controlled `[TEST]` records (AwehBet, Teknotribe). |
| Websites / audits | 2 audits, both completed, both of owner-controlled test sites; 2 audit jobs completed, none queued; 7 findings; 7 evidence links. |
| Opportunities / leads | 3 historical opportunities, 0 recommendation snapshots, 2 lead-v1 scores (the two test companies). **0 leads, 0 contacts, 0 deals, 0 tasks, 0 campaigns, 0 proposals, 0 suppression entries, 0 AI draft runs.** |
| Discovery data | The local extract (dataset `e818aa55-b7f5-4935-af98-181fc01828ce`, status ready, OSM data date 2026-10-25) holds **5,465 named business places** and 1,081 localities in the Geofabrik South Africa box (latitude -35.0 to -30.2, longitude 17.5 to 24.6). These are **not** workspace records. |
| Safety controls | `WEBSITE_AUDIT_ENABLED`, `AI_GENERATION_ENABLED` and `CAMPAIGN_DELIVERY_ENABLED` are unset (default off); the environment schema rejects `CAMPAIGN_DELIVERY_ENABLED=true` because no delivery provider adapter is approved. `.env` sets only the discovery provider and the ODbL terms acknowledgement. No audit-worker or extract process is running. |
| Workspace isolation | Workspace-scoped tables use composite foreign keys and `tenantWhere`; covered by tests (240 passing). Only one workspace exists, so isolation is test-verified, not live-verified. |
| CRM capability | Present: leads (status new, qualified, unqualified, converted, archived; one lead per company), contacts (source, confidence, do-not-contact), notes, tasks, activities, deals (identified, contacted, discovery, proposal, negotiation, won, lost), suppression entries, proposals, campaign preparation (draft and reviewed only). |

### Discrepancies worth knowing

1. **"Discovered Western Cape businesses" depends on the definition.** The workspace has 15; the extract has 5,465 candidates that nobody has imported. The shortlist therefore draws on the extract (authorised data, ODbL acknowledged), and none of its businesses exist as workspace companies yet.
2. **The extract does not know provinces.** It only records a province when OpenStreetMap tags one (114 places say Western Cape, 8 say another province, the rest are blank), and the box also covers parts of the Northern and Eastern Cape. "Western Cape" here is an inference from a conservative coordinate envelope (see section 3) and must be confirmed per business.
3. **Locality is often approximate.** 74% of extract places have no `addr:city`; the shortlist labels the nearest known place with a `~` prefix where it had to fall back to that.
4. **No candidate is in the workspace yet**, so existing duplicate checks (domain and name) found 0 overlaps with the 15 imported companies.

## 2. Pilot objectives and success criteria

Objective: find the first paying development client through a small, manually managed, evidence-led pilot. The pilot tests whether PRIZM.DEV can turn public business data into a short list of *verified* opportunities that a person is willing to contact.

Proposed success criteria (thresholds are the owner's decision; none are predictions):

- A reviewed first batch of 10 with a written evidence record per business and a clear outcome (qualify, needs audit, park, reject).
- Every "qualified" business has at least one human-verified observation of a real need, and an identified, lawful way to contact them.
- No outreach leaves the system without a recorded human approval.
- Honest funnel counts at each stage (section 7), including negative results.
- The owner sets, before outreach starts, what counts as pilot success (for example, "at least N conversations" or "one signed project"); this document does not assume N.

## 3. Candidate selection methodology

Source: dataset `e818aa55` only. Steps, all deterministic and reproducible from the data:

1. **Geography.** Keep places with latitude <= -33.0 and longitude <= 23.7 and a province tag that is absent or "Western Cape". This is intentionally conservative: it drops the Northern Cape and Eastern Cape edges and also some genuine Western Cape places north of -33.0 (for example Clanwilliam, Citrusdal and Beaufort West). Result: 5,001 of 5,465 places.
2. **Exclude chains and franchises**: any place with a `brand` tag, or whose normalised name appears three or more times (799 excluded). Hi-Q style franchise outlets without a brand tag can still slip through; the manual step must check.
3. **Exclude probable public-sector health facilities**: places tagged clinic or hospital (85), because they are unlikely to buy development services.
4. **Deduplicate** by normalised name plus locality, and by own-site domain (139 removed; the first record kept). Branches are not treated separately because the extract carries no documented reason to.
5. **Exclude test and irrelevant records.** `[TEST]` records are not in the extract; unnamed records do not exist in it.
6. **Eligible independent pool: 3,978.** Each is assigned one track:
   - **N** no website field recorded (Custom Website hypothesis).
   - **B** website recorded and the sector is booking-relevant (accommodation, beauty, medical and dental practices, restaurants and cafes).
   - **E** website recorded and a retail shop other than supermarket, convenience or kiosk (E-commerce hypothesis).
   - **R** other businesses with a recorded website (Technical Remediation and Redesign hypotheses, which need an authorised audit before anything can be asserted).
7. **Pick by quota** (N 15, B 12, E 10, R 13), highest points first, with at most 6 per locality and 6 per industry per track. Quotas are targets, not minimums: if a track has too few eligible businesses the list is allowed to be shorter. **The E track yielded only 6** (29 independent retail businesses with a recorded website exist), so the shortlist has **46** businesses, not 50. Padding it was rejected.

### Transparent triage points (0 to 12; not lead-v1 and not a prediction)

| Component | Max | Rule |
|---|---|---|
| Public information (info) | 3 | +1 phone recorded, +1 email recorded, +1 street and locality recorded |
| Verifiability (verif) | 2 | 2 if a website is recorded (it can be inspected); 1 if there is no website but a phone, email or street; else 0 |
| Relevance (rel) | 3 | 2 if no website recorded, else 1; +1 if the sector fits Booking or E-commerce; capped at 3 |
| Evidence strength (evid) | 2 | 2 if the recorded URL is http-only or a third-party/social page; 1 if (no website with a phone or email) or (website in a booking/retail sector); else 0 |
| Pilot suitability (suit) | 2 | +1 name unique in the data (independent), +1 opening hours recorded (a weak sign the listing is maintained) |

Ties break by name then OSM id. The points only decide what to look at first; they never assign a service. lead-v1 scores and historical opportunities are untouched.

### What the points do not mean

A missing website in OpenStreetMap does not prove the business has none. A technical or category signal does not prove a need. A Facebook page recorded in the website field is a *signal to check*, not a defect. No contact details, owners, budgets or needs were inferred; phone and email values are not reproduced in the shortlist.

## 4. Candidate shortlist

46 businesses, with recorded facts, unverified signals, hypotheses, unknowns and a next manual step per business: see `plans/client-acquisition-pilot-shortlist.md`.

Distribution: 15 with no website recorded and 31 with one; tracks N 15, B 12, E 6, R 13; 31 distinct locality labels (14 approximate); industries led by restaurants and cafes (10), accommodation (9) and retail (8). Nothing in the list is a confirmed opportunity.

## 5. Recommended first batch of 10

Listed at the top of the shortlist file: 3 no-website, 3 booking-relevant, 2 retail and 2 other-website candidates (highest points per track). Several booking-relevant picks score highly because their recorded "website" is a Facebook page, which is exactly what a person should check first. The batch is for *manual review only*.

## 6. Human-review workflow (proposed)

All steps are manual and use public information a person can legitimately read. No scraping of personal data.

1. **Triage (per business, about 10 minutes).** Confirm the business exists and is trading (public map and web search), is in the Western Cape, is not a branch of a chain, and is not a public body. Outcome recorded: confirmed, uncertain or reject.
2. **Website check (people only; no automated audit).** Open the recorded site or search for one. Record what is *seen*: works or not, mobile layout, outdated look, no way to book, no shop, broken pages. Each observation gets a date, the URL and a short note, and is labelled observed, user-supplied, inferred or unknown (the same categories the app already uses).
3. **Service-fit judgement.** The reviewer writes a one-line hypothesis, naming a service only when an observation supports it (for example "specific broken contact form" -> Technical Remediation). No fit is a valid outcome. Nothing is mapped automatically.
4. **Audit request (optional, gated).** Only if a specific, checkable technical concern exists. The owner approves each target, one at a time, as for the two earlier test audits; the single-page audit identifies itself and respects robots.txt. This pilot does not authorise any.
5. **Contact identification.** Use only business-published channels (the business's own site or listing, official registries). Record who/what, the source URL and the date. Record no private individuals' social profiles or personal numbers.
6. **Decision.** Qualify, park (needs more information), or reject, each with a reason. Qualified means: real business, verified observation of a need or a strong fit, and a lawful contact route.

Only businesses that reach a decision should be imported into the workspace, using a deliberately chosen path (see section 10).

## 7. Funnel and measurement

Funnel: Discovered -> Reviewed -> Qualified -> Contact identified -> Outreach approved -> Contacted -> Replied -> Meeting -> Proposal -> Won/Lost.

| Stage | Records it today | Gap |
|---|---|---|
| Discovered | Shortlist file; company record after import | none |
| Reviewed | Note on the company/lead | no stage; structured note convention only |
| Qualified | `lead_status = qualified` | none |
| Contact identified | A `contacts` row with source and confidence | none |
| Outreach approved | Campaign `reviewed` status (campaign preparation only) | not per-business; no approval record for a one-to-one message |
| Contacted | Deal stage `contacted`, plus a note | no sent-message record; delivery is disabled |
| Replied | Note | no activity type |
| Meeting | Deal stage `discovery`, plus a note | no meeting record |
| Proposal | Deal stage `proposal`; `proposals` table | none |
| Won/Lost | Deal stage `won`/`lost`, value, lost reason | none |

Measures to calculate from real counts (no rates are assumed here):

- **Qualification rate** = qualified / reviewed.
- **Verified opportunities** = businesses with at least one dated, human-observed need recorded (not model output).
- **Replies** = distinct businesses that responded / contacted.
- **Meetings**, **proposals**, **paying clients** = distinct businesses reaching each stage.
- **Revenue attributable to the pilot** = signed project value from businesses that entered through the pilot list, in the workspace currency, with the signing date. Projected or quoted revenue is never counted as revenue.

Report each as a count and a ratio with its denominator, and keep the stage counts even when zero.

## 8. Outreach approval workflow (proposed; nothing is sent)

1. Draft: a person writes the first message for one business, referencing only verified observations and including the sender's identity, the source of the contact details, and a clear opt-out.
2. Compliance check (checklist in section 9) completed by the drafter.
3. Review: the owner or an admin approves or rejects each message with a recorded note. The approval is for that business and that text.
4. Suppression check against `suppression_entries` and the contact's do-not-contact flag.
5. Send: **not possible in the app today**. Delivery is disabled and no provider is approved, so any first contact would be a manual, owner-controlled action outside the app, logged afterwards.
6. Log the date, channel and text; record replies and any opt-out immediately, and add opt-outs to suppression.

## 9. Legal, privacy and compliance considerations (South Africa)

This is a planning aid, not legal advice. Have a South African attorney review the outreach approach before any contact.

- **POPIA.** The Protection of Personal Information Act covers personal information of natural persons, and of existing juristic persons where applicable, so a business listing can still contain personal information (a sole trader's name and number). Plan for a lawful basis, purpose limitation, minimisation, accuracy, security, retention limits and a way to answer access and correction requests. Consider whether PRIZM.DEV needs to register an information officer with the Information Regulator.
- **Direct marketing.** Unsolicited electronic marketing (email, SMS, automated calls) is restricted by POPIA section 69 and by the Electronic Communications and Transactions Act; both centre on consent or an opt-out arrangement, a way to refuse, and being able to say where the details came from. The Consumer Protection Act adds a right to refuse marketing. How these apply to business-to-business contact, and to sole proprietors, is a legal question to settle first.
- **Source and attribution.** The extract is OpenStreetMap data under ODbL 1.0: keep the attribution and share-alike obligations in mind if data is republished. Phone and email values are not copied into the plans.
- **Minimise what is stored.** Import only businesses that reached a decision. Record contact source and date. Delete rejected prospects' working data on a defined schedule.
- **Honesty in messages.** No invented findings, no implied relationship, no unverifiable claims about their site.
- **Audits.** Only owner-approved, single-page, identified, robots-respecting audits.

## 10. Technical gaps that would stop the pilot operating

1. **Named businesses cannot be imported precisely.** Discovery imports by place, industry and radius (up to 50 km, 5 industries, 200 records per run), so it would pull in many unrelated businesses. The existing CSV import is a workable manual route for chosen businesses, but it records provenance as CSV, not the extract.
2. **Website audits are off.** Enabling them needs an explicit decision, a real contact in the crawler identity, and per-target approval. Audits are single-page and cannot by themselves justify a redesign.
3. **No outreach delivery.** The environment schema refuses to enable campaign delivery; there is no provider adapter, no per-message approval record and no sent-message log.
4. **CRM stages do not cover the funnel.** There is no state for reviewed, outreach approved, replied or meeting, and no activity type for sent or received messages. A notes-and-tasks convention could cover this for 10 to 50 businesses without a migration, but reporting on it would be manual.
5. **No place to store a verified-observation record** except notes. Structured evidence for non-audit observations does not exist.
6. **Contact identification is manual.** The extract has business phone/email flags only; there is no approved enrichment source, which is deliberate.
7. **Geography is approximate** (section 1); a proper boundary check would need an authoritative province or municipality boundary dataset.
8. **Funnel reporting** in `/app/reports` is not built around these stages; counts would be taken from the database or a spreadsheet.
9. **Single workspace and member:** fine for the pilot, but multi-user review roles are untested live.

## 11. Data-quality limitations

- OpenStreetMap is volunteer-edited: coverage is uneven, and entries may be closed, moved or renamed. A listing's age is unknown.
- Website fields are often a Facebook page, a directory page or a defunct builder site (for example `business.site`, which Google no longer serves). They are signals to check, not conclusions.
- 4,055 of 5,465 extract places have no `addr:city`; 14 of 46 shortlist localities are nearest-place guesses.
- Chain detection relies on `brand` tags and repeated names; franchise outlets can be missed (for example a store page on a franchise site).
- The coordinate envelope drops genuine Western Cape places north of latitude -33.0.
- The sector buckets (booking, retail) come from OSM tags; a hairdresser may not need bookings and a shop may already sell online.
- A thrift shop or community project can look commercial but be a non-profit.

## 12. Recommended next action

Review the first batch of 10 by hand (section 6, steps 1 to 3), recording evidence in a simple sheet or in notes after importing only those you keep. Then decide: (a) whether an audit is warranted for any business with a concrete concern, and (b) your pilot success threshold. No audit, import or contact should happen without your explicit approval.

## Verification of this phase

Read-only database access only; before/after hashes are recorded in the final report. Files created: this document and `plans/client-acquisition-pilot-shortlist.md`.
