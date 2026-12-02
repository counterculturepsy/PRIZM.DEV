# Client-acquisition pilot: verification of the first 10 prospects (2026-10-27)

Status: RESEARCH REPORT for owner review. Research only. No outreach, import, audit, CRM change or database write took place. Observation date for everything below is **2026-10-27** unless another date is given.

Records are the exact shortlist rows in `plans/client-acquisition-pilot-shortlist.md` (OSM ids in the table). Contact details (phones, emails, personal names) are deliberately not reproduced.

## Method and boundaries

- Public pages were opened in an ordinary browser: the recorded OSM website, the business's other public web presence, directory listings and public Facebook pages that load without signing in.
- No audit worker, scans, probing, crawling, login or bot-challenge bypass. A DuckDuckGo bot challenge and a Cloudflare challenge on a tourism site were not attempted; Facebook pages that showed "content isn't available" were not pursued.
- Search-engine summaries are secondary: where a conclusion depends on a page, it was opened directly. Claims from search summaries only are labelled LIKELY.
- Labels: **VERIFIED** (seen directly today), **LIKELY** (strong indirect evidence), **UNKNOWN** (could not be established), **CONTRADICTED** (the source data is shown to be wrong or out of date).
- Whether a Western Cape location is verified rests on the public address (street and town) which every listing agrees on.

## Comparison

| # | Business (OSM) | Trading | Location (WC) | OSM website current? | Relevant capability exists? | Outcome | Suitability rank |
|---|---|---|---|---|---|---|---|
| 1 | Coco Cabana Selfcatering (node/12438310901) | UNKNOWN | VERIFIED Kleinmond | Not viewable (Facebook profile unavailable) | Unknown | Unable to verify | 7 |
| 2 | Cup of Life Coffee Shop (node/4350614091) | LIKELY | VERIFIED Kuils River | CONTRADICTED (active page is a different Facebook URL) | Orders by WhatsApp; no booking need seen | Insufficient evidence | 4 |
| 3 | Dr. B.M. Sher (node/4349376695) | LIKELY | VERIFIED Green Point | VERIFIED live | No online booking; contact form only | **Worth further investigation** | **2** |
| 4 | Bean Blessed Coffee (node/13020774326) | LIKELY | VERIFIED Mossel Bay | n/a (none recorded); none found | Unknown | Insufficient evidence | 3 |
| 5 | Ben's on the Beach (node/705460007) | VERIFIED, **renamed Sol's On The Beach** | VERIFIED Strand | n/a; own new site exists | Has table-booking enquiry form | Not suitable (at present) | 6 |
| 6 | Blue Goose (node/2162839119) | VERIFIED | VERIFIED Gansbaai | n/a (none recorded) | No own restaurant site found | **Worth further investigation** | **1** |
| 7 | Out of Madagascar (node/6426042836) | LIKELY (store) | LIKELY Gordon's Bay | VERIFIED live but "closed down" page | Online shop deliberately closed | Not suitable | 8 |
| 8 | Bitcoin Ekasi Thrift Shop (node/13200532983) | UNKNOWN | VERIFIED Mossel Bay | CONTRADICTED (domain does not resolve today) | Unknown | Not suitable (commercial pilot) | 9 |
| 9 | Basson & Louw (node/8490943447) | CONTRADICTED (firm liquidated) | VERIFIED Malmesbury | VERIFIED live | n/a | Not suitable | 10 |
| 10 | Jeep Tours Cape Town (node/13167475201) | VERIFIED | LIKELY Cape Town | VERIFIED (redirects to new domain) | Online booking exists (third party) | Not suitable | 5 |

Rank orders suitability for further manual sales qualification (1 = most suitable), not lead-v1.

## Individual findings

### 1. Blue Goose, 22 Hoop Street, Gansbaai: WORTH FURTHER INVESTIGATION (rank 1)

- **VERIFIED trading:** public Facebook page shows a "We're hiring, kitchen staff" post a day old, 3.2K followers, 274 reviews, address 22 Hoop Street, Gansbaai (observed 2026-10-27). https://www.facebook.com/bluegoosegansbaai/
- **VERIFIED location:** the address matches OSM exactly; Gansbaai is in the Overstrand municipality, Western Cape; Xplorio's Gansbaai tourism listing also describes it as a long-established restaurant and a tourism member. https://xplorio.com/gansbaai/blue-goose/
- **What it offers:** upmarket seafood and grill restaurant with garden seating and function space (55 inside, 40 outside), per the tourism listing.
- **Web presence:** OSM records no website, and none was found: only Facebook and directory pages. **LIKELY** none exists. The domain that appears in the Facebook page's contact email serves what looks like an unrelated placeholder WordPress site (an "Études architecture" template, "Hello world!" post dated 2024-04-17), not a restaurant site (observed 2026-10-27, https://blougans.co.za/). Whether that placeholder is theirs or a developer's leftover is UNKNOWN. `bluegoose.co.za` resolves but returned an empty page and a certificate mismatch; ownership UNKNOWN.
- **Booking:** the tourism listing offers a "Table reservations / enquiries" button; a monthly 12-seat dinner needs reservations. No online booking system was seen. UNKNOWN whether they take reservations by phone only.
- **Plausible need (HYPOTHESIS ONLY):** a restaurant website with menu, enquiries and table/function booking; service hypothesis: Custom Website Design & Development, later Booking & Reservation Systems.
- **Why the owner might value it:** reservations and function enquiries are direct revenue; guests currently find the restaurant through directories and Facebook only.
- **Reasons it may not be a good prospect:** a Facebook-first approach may suffice; the owners may be happy with directory bookings; hospitality budgets are unknown; the placeholder site may belong to an unrelated party; the restaurant is busy hiring, not necessarily buying web services.
- **Unverified:** decision-maker, budget, whether a site is already planned, ownership of the placeholder domain.
- **Next action:** human check of the Facebook page's booking mechanism and reviews for "how to book" friction; confirm no own site via a Google search from a normal browser; do not contact yet.

### 2. Dr. B.M. Sher, 3 Ashstead Road, Green Point: WORTH FURTHER INVESTIGATION (rank 2)

- **Identity VERIFIED:** the practice site "My Dentist" lists 3 Ashstead Road, Green Point, and says it was established in 1991 by Dr Bryan Sher, matching the OSM address. The "B.M." initials are not shown on the page. https://mydentist.co.za/
- **Trading LIKELY:** the site is live and current in layout; no independent third-party confirmation was found (search results were irrelevant).
- **Location VERIFIED:** Green Point, Cape Town, Western Cape.
- **OSM website:** VERIFIED live, but the recorded `http://` URL does not redirect to HTTPS in an ordinary browser: `http://www.mydentist.co.za` ended at `http://mydentist.co.za/` (unencrypted), while `https://mydentist.co.za/` works with a valid certificate and a canonical link to the HTTPS address. This is a small, verifiable configuration gap, not a proven vulnerability. The contact form submits to whichever scheme the visitor arrived on.
- **Other observable issues (low severity):** "Media Centre: Coming soon!", a stray comma in the page title, mismatched "Opening Hours/Opening Times" labels, a Facebook link to a page named "AshsteadHouse", spelling slips in the school names, and a generator tag reporting WordPress 5.7.20 (version age not assessed and no vulnerability testing was done).
- **Capabilities:** a generic contact form and a WhatsApp number; no online appointment booking seen (UNKNOWN whether the practice uses a separate booking system).
- **Plausible need (HYPOTHESIS ONLY):** online appointment requests and a tidy-up of the site (Booking & Reservation Systems, or a small Technical Remediation job; a Redesign only if the owner wants one).
- **Commercial value:** fewer phone-only bookings and a more professional first impression for a long-established practice.
- **Reasons it may not be a good prospect:** appointments may be handled through reception software or WhatsApp; healthcare practices may be wary of third-party booking and data rules; the remediation items are small in value; the practice's budget and needs are UNKNOWN.
- **Next action:** manual check of how appointments are booked (phone, WhatsApp, forms) and whether the practice appears on booking platforms; confirm trading via an independent listing.

### 3. Bean Blessed Coffee, 13 Marsh Street, Mossel Bay: INSUFFICIENT EVIDENCE (rank 3)

- **Identity/location:** LIKELY. A Bitcoin map merchant entry lists the same address, hours and a community survey date of 2025-11-18 (https://btcmap.org/merchant/27407). A Mossel Bay tourism listing exists but returned HTTP 403 and a bot challenge, so it was not read. https://visitmosselbay.co.za/listing/bean-blessed-coffee/
- **Trading:** LIKELY (surveyed in 2025, indexed by tourism and guide sites); not seen directly.
- **Web presence:** no own website found; the Facebook page linked in the directory uses a different (former) name and is not viewable without signing in (UNKNOWN content).
- **Plausible need:** none shown beyond the generic hypothesis of a small website. HYPOTHESIS ONLY: Custom Website.
- **Reasons it may not be a good prospect:** a small independent café with a mobile coffee unit and a free-mail business address; no evidence of budget or need.
- **Next action:** only if the owner wants a weak lead: view the public Facebook page from a normal browser and check for a website mention.

### 4. Cup of Life Coffee Shop, Kuils River: INSUFFICIENT EVIDENCE (rank 4)

- **Trading:** LIKELY. The current public Facebook page (a different URL from OSM's, which shows "unavailable") lists 26 Langverwacht Road, Kuils River, 1.2K followers, and a food-order post dated "5 October" (year not displayed). https://www.facebook.com/CupOfLifeKSG/
- **Contradiction:** the OSM-recorded Facebook URL is not the active page. The address in OSM has no house number.
- **Affiliation:** the page's contact email and website domain point to a church organisation (`suidkerk.org.za`). LIKELY church-affiliated; this is an inference from the domain, not a stated fact.
- **Capabilities:** orders via WhatsApp; dine-in and collection.
- **Why unlikely:** community/church setting, small scale, no visible commercial need.
- **Next action:** none unless the owner wants to confirm the church relationship.

### 5. Jeep Tours Cape Town: NOT SUITABLE (rank 5)

- **VERIFIED trading and capability:** `http://jeeptours.co.za` redirects (in an ordinary browser) to `https://jeeptours.capetown/`, a modern WordPress site (footer "© 2026", "Powered by Involved Digital"), with "Book Now" links to a third-party booking platform for five tours. https://jeeptours.capetown/
- **OSM website:** CONTRADICTED as the canonical address; it redirects. The `http://` in OSM does not mean HTTPS is unsupported.
- **Location:** LIKELY Cape Town; the street address was not confirmed independently.
- **Observation (UNKNOWN significance):** the "Book Now" links carry pre-filled dates from April 2025. I did not test the booking flow.
- **Why unsuitable:** an agency-maintained, current site that already has online booking.

### 6. Ben's on the Beach / Sol's On The Beach, 142 Beach Road, Strand: NOT SUITABLE AT PRESENT (rank 6)

- **Identity CONTRADICTED:** `bens.co.za` redirects to `https://solsonthebeach.co.za/`, "Sol's On The Beach Strand", same address; a visitor review on the site says new owners took over and the name was changing. The OSM name is out of date. https://solsonthebeach.co.za/
- **VERIFIED trading:** hours and menu shown, "Copyright © 2026", reviews widget showing 2,183 reviews.
- **Capability:** a table-booking enquiry form, call and WhatsApp buttons; not a live reservation system.
- **Why unsuitable:** a new owner has just launched a new site. A live booking system could be a later hypothesis but there is no evidence of need.

### 7. Out of Madagascar, Gordon's Bay: NOT SUITABLE (rank 8)

- **VERIFIED:** the recorded site displays "Website Closed Down: we have decided to permanently close down our website and focus on our stores" (page last modified 2022-10-18). https://www.outofmadagascar.co.za/
- **Trading (store):** LIKELY. A mall review lists a clothing boutique with this name in Gordon's Bay Mall (undated). The OSM street address was not independently confirmed.
- **Contradicts the hypothesis:** the owner explicitly decided against e-commerce.
- **Next action:** none.

### 8. Bitcoin Ekasi Thrift Shop, 22 D. Elles Street, Mossel Bay: NOT SUITABLE FOR THIS COMMERCIAL PILOT (rank 9)

- **Website:** the recorded domain `ekasithrift.store` does not resolve today (public DNS returns non-existent domain; ordinary browser navigation failed), although a search index lists it as the shop's site. Reason UNKNOWN (lapsed domain or DNS fault).
- **Identity:** LIKELY a community thrift store connected to Bitcoin Ekasi, described as a project of a registered non-profit (https://bitcoinekasi.com/). Whether it still trades is UNKNOWN.
- **Why unsuitable:** a donation-funded community project is a weak fit for a paid development pilot, though a working site could matter to it.

### 9. Basson & Louw, Hof Street, Malmesbury: NOT SUITABLE (rank 10)

- **VERIFIED:** the recorded site states "Basson & Louw was a law firm based in Malmesbury, Western Cape, but has been liquidated" (page last modified 2025-03-25; generator Mobirise). HTTPS also works. http://bassonlouw.co.za/
- **OSM data is out of date:** the business is not trading under this name.

### 10. Coco Cabana Selfcatering, 18 Luckhoff Street, Kleinmond: UNABLE TO VERIFY (rank 7)

- **Location VERIFIED:** coordinates and address match a listing at Kleinmond (Western Cape).
- **Trading UNKNOWN:** a leading South African accommodation platform now says "This establishment is permanently unavailable" (observed 2026-10-27, https://www.lekkeslaap.co.za/accommodation/coco-cabana). That means it left the platform, not necessarily that it closed; it may now take direct bookings.
- **OSM website:** the recorded Facebook profile shows "content isn't available" without signing in; UNKNOWN whether it is private, removed or login-gated.
- **Next action:** none until trading is established by an independent source.

## Top three for a future sales conversation

1. **Blue Goose, Gansbaai** (worth further investigation): verified, busy, no own site found, recorded reservation pathway. Strongest candidate.
2. **Dr. B.M. Sher / My Dentist, Green Point** (worth further investigation): established practice, live site, no online booking, small verifiable issues.
3. **Bean Blessed Coffee, Mossel Bay** (conditional; insufficient evidence): a weak, unconfirmed candidate; only a place-holder because no other of the ten reached the bar. It should not go forward without more verification.

Only two of the ten meet the bar of "worth further investigation". Five are not suitable, one cannot be verified, and two have insufficient evidence.

## What this tells us about the shortlist

- Of ten OSM-based records, three had stale or contradicted identity data (Ben's renamed, Basson & Louw liquidated, Out of Madagascar's site closed). The shortlist's "recorded website" and "trading" signals need a human check before any step, as planned.
- Several high-scoring "third-party website" cases (Facebook pages) turned out to be unviewable or the wrong page, so the points rubric over-rewards that signal. It is a reason to look, not evidence.
- A "no website recorded" business can still have a modern site (Sol's), so the N track needs the same check.

## Remaining uncertainties

- Independent trading confirmation for Dr Sher, Bean Blessed, Cup of Life and Coco Cabana.
- Whether Blue Goose has any website, or owns the placeholder domain.
- Owners, decision-makers, budgets and purchasing intent for all ten (none was researched or inferred).
- Facebook pages that need sign-in were not accessed.

## Sources (opened 2026-10-27)

- https://www.facebook.com/bluegoosegansbaai/ ; https://xplorio.com/gansbaai/blue-goose/ ; https://blougans.co.za/
- https://mydentist.co.za/ ; http://mydentist.co.za/
- https://jeeptours.capetown/ (via http://jeeptours.co.za)
- https://solsonthebeach.co.za/ (via https://www.bens.co.za/)
- https://www.outofmadagascar.co.za/ ; http://bassonlouw.co.za/ ; https://bassonlouw.co.za/
- https://www.lekkeslaap.co.za/accommodation/coco-cabana ; https://www.facebook.com/profile.php?id=61570447000712
- https://www.facebook.com/CupOfLifeKSG/ ; https://m.facebook.com/cupoflifekuilsriver/
- https://btcmap.org/merchant/27407 ; https://bitcoinekasi.com/ ; ekasithrift.store (DNS check)

## Recommended next step

Await the owner's decision. If approved, take only Blue Goose and Dr. B.M. Sher forward to manual sales qualification (booking mechanism, independent trading confirmation, contact route that is lawful), and decide whether to import those two into the workspace. No outreach, import or audit has occurred.
