# Kaafila MVP

Kaafila collects each traveller’s budget and deal-breakers privately, reads the answer back for confirmation, and reveals a shared plan only after every active member confirms. The organiser sees names and progress, never budgets or preferences. The published group page shows the unattributed minimum ceiling and up to three fitting sample options. Each traveller sees only their own ceiling, share and spare.

## Setup

Use Node.js 22.18+ and npm. The app uses Next.js App Router, TypeScript, Tailwind and Supabase Postgres.

```sh
npm ci
cp .env.example .env.local # new checkouts only; preserve existing credentials
npm run check:supabase
npm run dev
```

Open http://localhost:3000. Never commit `.env.local` or paste server keys into chat.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase Secret key (`sb_secret_…`) or legacy service-role key. Never prefix with `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_APP_URL` | Canonical app origin; localhost in development, production URL on Vercel |
| `NEXT_PUBLIC_POSTHOG_KEY` | Optional analytics; leave empty to disable |

All Supabase clients live in `src/lib/server` and import `server-only`. Browser components use Server Actions only. Every table has RLS enabled, no browser-role policies, and no anon/authenticated table or RPC privileges. Only the server service role accesses data.

## Database and sample options

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --linked
npm run seed:options
```

The project ref is the hostname part before `.supabase.co`. Apply every migration in `supabase/migrations` in order; do not edit applied migrations. `001_init.sql` creates the five tables, audit restrictions, state guards and transactional command RPC. Later migrations add version-bound confirmation, private-link claiming and the atomic shared plan projection.

The seed upserts six Goa and six Da Nang options with fixed IDs. Notes explicitly mark them as sample data; prices are illustrative, not live offers. `checked_on` uses today in Asia/Kolkata.

## Screens and privacy

| Route | Access and contents |
|---|---|
| `/` | Shared landing |
| `/new` | Create a trip with at least three different names |
| `/o/[organiser_token]` | Organiser bearer link: names/statuses, counts, invite and reveal controls only |
| `/j/[invite_code]` | Shared name picker; never embeds member tokens |
| `/g/[invite_code]` | Shared progress before publication; unattributed group ceiling and fitting options after publication |
| `/m/[member_token]` | Private bearer link: own intake, read-back, confirmation and published share/spare |

Shared surfaces are cream; private surfaces are maroon with an “only you” pill. Fonts and tokens come from `design/` (Great Rewiring kit).

Reveal rechecks readiness inside the database transaction; hiding/disabling a button is not the security boundary. All active members must confirm and meet `min_responders`. The plan uses the minimum ceiling, excludes every member’s blocked tags, and sorts fitting options by price descending. Only the published group projection exposes the unattributed minimum; no shared projection contains attributed inputs, private notes or blocked-tag lists. The organiser never receives any monetary aggregate.

A read-back confirmation includes its version. Stale confirmations fail. Editing an answer reopens the trip, removes the public plan, and requires explicit reconfirmation and another reveal. A type-only `publish` audit event distinguishes “Plan updating” from initial intake. Events enforce an empty payload in SQL, so amounts and preferences cannot be recorded in payloads. Successful commands are audited; failed transactions roll back.

Private spare equals that member’s ceiling minus the highest-ranked fitting option price. When no option fits, share falls back to the group maximum and is labelled an estimate. A share exceeding the member’s ceiling throws. Plans are computed from current option data, not booked or stored as immutable snapshots.

The first name selection claims the private URL and sets an HttpOnly, SameSite cookie. A different invite holder cannot reissue a claimed link. Keep the original private URL secret; it remains a bearer credential. All pages send `Referrer-Policy: no-referrer`.

Optional PostHog sends only `trip_created`, `invite_copied`, `member_opened`, `deferral_shown` and `member_confirmed`. Autocapture, pageviews and session replay are disabled. Event properties are allowlisted; amounts, preferences, names, notes, URLs and tokens are not sent.

## Tests and cleanup

```sh
npm test
npm run lint
npx tsc --noEmit
npm run build
npm run check:foundation
npm run check:preferences
# With npm run dev running:
npm run test:ui
npm run cleanup:test-data
```

Vitest executes the actual migrations in embedded Postgres and checks RLS, state guards, version confirmation, plan filtering, public projections, audit payloads and spare arithmetic. It does not touch remote data.

Playwright creates a `[test]` four-member trip, confirms every answer, reveals the plan, checks organiser/group/private HTML for leaks, verifies clipboard/share links, and tests editing/reconfirmation. It also checks 390px layouts, focusable controls and minimum 48px tap targets. Chrome on macOS is used when available; otherwise run `npx playwright install chromium` or set `CHROME_PATH`. `BASE_URL` and `QA_OUTPUT_DIR` override the origin/artifact directory. Screenshots and test URLs stay in a temporary directory.

All remote test/preview trips must start with `[test]`. Cleanup deletes only that prefix and cascades to its members, inputs and events. It never deletes options or untagged user trips. `check:foundation` deletes only its own exact test trip in a finally block.

## Deployment

Link to the intended Vercel team/project, confirm the resolved project, and configure Production and Preview environment variables securely. Keep the server key sensitive. Set `NEXT_PUBLIC_APP_URL` to the production domain and redeploy after changing it. Never upload `.env.local` as a public asset or put server keys in client code.

```sh
npx vercel link --yes --project kaafila-app --scope YOUR_TEAM
npx vercel project inspect --non-interactive
npx vercel --prod
```

Smoke-test landing, create a `[test]` trip and open its invite:

```sh
node --env-file=.env.local scripts/qa/production-smoke.mjs
npm run cleanup:test-data
```

`BASE_URL` overrides the production origin. The smoke test checks live invite URLs and scans public JavaScript for the configured server key without printing it.

## Known limitations

- No automated WhatsApp nudges; copy/share controls open WhatsApp or the clipboard.
- Join is self-selection and lets someone pick an unclaimed name. It is not identity verification.
- Typed input only: no voice or AI yet.
- Option prices are sample data, without live availability or bookings.
- No payments, persistent chosen-plan snapshot or booking checkout.
- Organiser/group/confirmed-member views refresh every ten seconds.
- The existing npm audit reports five high-severity advisories in the ESLint dependency chain. A forced downgrade has not been applied.


## Module M1: private preferences

Trip setup adds origin city, a date window, trip length in nights and fixed/shortlist/open destination mode. Private intake uses eight steps: budget, available dates, up to four interests, pace, rooms, food, deal-breakers and notes. Every answer is summarised before explicit confirmation. Budget and date deferrals remain unconfirmed; editing any preference requires reconfirmation.

`available_dates` is a flat Postgres `date[]` containing start/end pairs. The server and UI use `{start,end}` objects. The end date is the day a traveller can return: three nights require at least three days between start and end. Multiple ranges are allowed. Native calendar inputs enforce the trip window, with the same bounds and minimum length checked in SQL. Existing trips without a window/length retain their earlier budget-only confirmation rules.

`src/lib/engine/preferences.ts` contains pure, server-only functions. `getGroupProfile(trip_id)` in the server layer loads a snapshot only when all active members are confirmed and the responder minimum is met. The profile contains aggregate date windows, minimum ceiling, a normalised interest vector, median pace, room counts and dietary constraints. It is not passed into organiser or group page props. The original group maximum remains the sole public budget aggregate.

Date overlap finds windows that fit the requested number of nights for everyone, or the highest possible attendance when no universal overlap exists. Windows can contain several valid departure dates. `privateDateConflicts` receives only the authenticated traveller’s availability and returns only their own date-fit flags. No list of excluded members is exposed. Date alternatives do not publish automatically or weaken the existing confirmation/reveal rules.

Interest weights divide each interest count by total selections (sum is one; all-zero if nobody selects any). Even-sized pace groups use the average of the two middle values. Room counts assume two travellers per shared room; each own-room traveller gets one room, with an odd sharing remainder needing another room. Food constraints are the union of selected diets; `no_pref` adds no constraint. Notes and ideal-day text never enter the profile. The final step has one free-text field; legacy ideal-day answers are folded into it so earlier answers remain editable.

The new migration preserves RLS deny-all, server-only access and empty event payloads. No additional private fields, dates, interests, food/room preferences or notes are added to organiser/group HTML or analytics. Profile reads log only their operation type.

`npm run check:preferences` creates an isolated four-person `[test]` trip on the configured database, computes a GroupProfile including a no-common-overlap case, verifies private conflict flags and empty audit payloads, and deletes only that exact trip in a finally block.

## Module M2: catalog and offline imports

The catalog has four server-only tables: `destinations`, `stays`, `pois` and `transport_bands`. All have RLS enabled with no anon/authenticated grants or policies. `kaafila_catalog_overview()` is an invoker function callable only by the service role. There are no runtime imports, network calls or background jobs wired from app routes to `scripts/ingest`.

```sh
npx supabase db push --linked
npm run seed:destinations
npm run ingest:mindcase
npm run ingest:places
npm run ingest:tags
```

The seed upserts the twelve requested destinations and 48 transport bands: Delhi, Mumbai, Bengaluru and Jaipur to each destination. Stable IDs make reruns safe. Every seed row is `source=curated`, `notes=verify`. All numbers, seasons and travel durations are illustrative review assumptions, not researched quotes or live availability. Daily costs are per person; transport bands are one-way per-person INR estimates including possible connections. Jaipur-to-Jaipur is a local cab placeholder. Verify every value before planning. The exact seeded values, including IDs, tags, months, sources and dates, are written to `data/seed/catalog-review.csv` on each seed run. Edit the seed source and rerun when approving corrections; the CSV is a review export, not an import endpoint.

### Mindcase stay exports

Put UTF-8 JSON files under `data/raw/mindcase/`. Supported containers: an array, `listings`, `results`, `properties`, `data`, `data.listings` or `data.results`. Rows may be direct objects or wrapped in `listing`. Accepted aliases:

| Catalog field | Export fields |
|---|---|
| destination | `destination` or `city`, matching a seeded destination name |
| name | `name`, `title`, `property_name` |
| url | `url`, `listing_url`, `property_url` |
| kind | `kind`, `property_type`, `type`; entire home/rental unit maps to apartment; guesthouse maps to homestay |
| nightly INR | `price_per_night_inr`, or numeric/amount/value price with explicit `currency=INR`; foreign/unknown currencies are skipped, never guessed |
| sleeps / rooms | `sleeps`, `accommodates`, `capacity`, `max_guests` / `rooms`, `bedrooms`, `room_count` |
| rating | `rating`, `rating.value`, or `review_score`; review_score defaults to a ten-point scale, otherwise five; `rating_scale` overrides |

Only allowlisted stay columns and known planning tags survive. Hosts, owners, reviewer identities, reviews, contact details, images and raw JSON are discarded. Listing URL tracking/query parameters and fragments are removed, Airbnb domain variants and Booking language suffixes are canonicalised, and duplicate URLs merge before a database upsert. Last row in sorted file order wins for duplicates. `checked_on` records the import day in Asia/Kolkata, not the age of a provider export or a fresh availability check. The importer reports counts without printing raw rows or provider bodies.

`_sample.json` contains eight deliberately fake Goa listings named “Sample …”, using `example.invalid` URLs. Its source is `sample`; other files use `mindcase`. Real raw exports are ignored by Git and excluded from Vercel uploads. Only the two fake `_sample.json` fixtures are committed. No raw export is copied into `public/` or the database.

### Places

Without `GOOGLE_PLACES_API_KEY`, `ingest:places` loads the six fake Goa POIs from `data/raw/places/_sample.json`, one per food/nightlife/beach/nature/culture/adventure category. Names and place IDs clearly identify them as sample data. These are not actual Google Places results.

With a key, the script queries Places Text Search (New) once per destination/category. `PLACES_PER_CATEGORY` optionally sets the number of results (default five; 1–20). It requests only `places.id`, stores those IDs plus Kaafila's destination/category/source/import-date metadata, and upserts by place ID. Live rows have null name/rating/price/coordinates. It does not cache Google names, ratings, reviews, photos or coordinates. The full POI schema is populated by our fake fixture and remains available for independently licensed data later. Provider errors are reported by HTTP status without logging keys or response bodies. No automatic retries or silent sample fallback hide a configured provider failure.

Google's [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) restrict prefetching/caching/storage beyond the stated exceptions; [place IDs](https://developers.google.com/maps/documentation/places/web-service/place-id) are exempt. Do not assume names/ratings have a blanket 30-day caching allowance. If future screens display Google content, follow the current Google Maps and third-party attribution requirements, and publish the required Terms of Use and Privacy Policy. Admin source counts do not display Google content. Recheck current terms before expanding the live field mask or persistence.

### Optional review tags

`ingest:tags` skips gracefully, with no provider call or DB write, when `GEMINI_API_KEY` is absent. When enabled, also set `CATALOG_TAG_MODEL` to an available Gemini model. It reads reviews only in process memory from Mindcase exports, removes structured host/reviewer names and obvious emails, phone numbers and links, requests structured JSON, validates the five permitted tags (`good_for_groups`, `nightlife_nearby`, `quiet`, `walkable`, `dorm_style`) and stores only merged tags. Reviews and model text are never stored or printed. Free-text redaction cannot guarantee removal of every possible identity; use appropriately licensed, de-identified exports. Tagging does not change a listing's checked date. Gemini and Google keys are offline-only environment variables and must not use `NEXT_PUBLIC_`.

### Admin catalog

Open `/admin/catalog`. The browser's HTTP login prompt uses username `admin` and password `ADMIN_TOKEN`. A server-generated random token is saved locally in `.env.local`; its value is never printed or committed. Configure this server-only secret in each deployment environment to enable access there. Scripts/tests can instead use an `Authorization: Bearer` header. Tokens in query parameters are not accepted. Missing/wrong/unconfigured tokens return HTTP 401 before any database access; valid access uses constant-time comparison. Responses are private/no-store, noindex, and suppress referrers. Use HTTPS on deployed environments.

The page shows counts per destination, oldest/newest imported checked dates and a four-way source mix (curated/sample/mindcase/places). Source mix counts include the destination row, its stays, POIs and transport bands. No raw exports, reviews, credentials or traveller data appear on this page. The catalog dashboard calls only the database aggregate RPC, never import scripts or provider APIs.

Tests cover personal-field stripping, URL canonicalisation/de-duplication, foreign-currency rejection, seed coverage and CSV completeness, fake/live POI separation, tag redaction and validation, no-key skipping, real table/RPC browser-role denial, SQL upsert idempotence, and admin HTTP 401/rendering behaviour.

With the app running and fixture imports loaded, run `npm run test:catalog` for HTTP 401 checks plus the authenticated 390px dashboard/counts check. The script reads the admin token from `.env.local` without printing it.
