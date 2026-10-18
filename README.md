This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Kaafila local setup

The scaffold uses the Next.js App Router, TypeScript, Tailwind and ESLint. Phase 2 includes the landing page, trip setup, organiser board, invite picker and private intake/read-back screens.

Use Node.js 22.18 or newer for the TypeScript connection-check script (verified with Node.js 26).

1. Install dependencies with `npm ci`.
2. For a new checkout, copy `.env.example` to `.env.local` and fill the Supabase Project URL, server key and local app URL. Existing local credentials must not be overwritten.
3. Keep the server key in `SUPABASE_SERVICE_ROLE_KEY`. This accepts a new Supabase Secret key or a legacy service_role key. Never prefix this variable with `NEXT_PUBLIC_`, import it into client code, or commit it.
4. Run `npm run check:supabase`. The read-only probe accepts the expected missing-table response; it creates no tables and writes no data.
5. Run `npm run dev` and open the local URL printed by Next.js.

Other checks: `npm run lint` and `npx tsc --noEmit`.

The Great Rewiring kit is in `design/`, including fonts, assets, `tokens.css` and `DESIGN-SYSTEM.md`.

Supabase CLI configuration is committed under `supabase/`. For a new checkout, run `npx supabase login`, then `npx supabase link --project-ref YOUR_PROJECT_REF`. The ref is the Project URL hostname before `.supabase.co`. Login credentials and local link metadata stay outside source control.

Vercel import is pending Monday. The current npm audit reports five high-severity advisories in the ESLint dependency chain; no forced downgrade has been applied.


## Foundation phase

Migration: `supabase/migrations/001_init.sql`. It creates `trips`, `members`, `private_inputs`, `options` and `events`. Every table has RLS enabled, with no anon/authenticated policies and no browser-role table or RPC privileges. Only the server service role accesses the data.

`src/lib/server/data.ts` exports `createTrip`, `joinByInvite`, `getMemberByToken`, `submitPrivate`, `confirmPrivate`, `editPrivate`, `getOrganiserStatus`, `computePlan`, `getPrivateView` and `publish`. All modules in `src/lib/server/` import `server-only`. CLI scripts use the `react-server` Node condition; browser imports remain blocked by Next.js.

- `createTrip` accepts `{name, destination?, dates?: {start_date?, end_date?}, memberNames}`. Dates use YYYY-MM-DD. It returns `trip_id`, `organiser_link` and `invite_link`. Every token uses 24 random bytes, encoded as base64url.
- Trip creation returns `/o/` organiser and `/j/` invite links. Invite lookup returns names/statuses and never includes member tokens in the shared page.
- `submitPrivate` and `editPrivate` replace the private answer. Edits require a positive amount and invalidate confirmation. Versions increment on replacement; raw private inputs never go into events.
- `getOrganiserStatus` returns names/statuses and counts only. It never returns budgets, deal-breakers, ideal days, private input versions or member tokens.
- `computePlanPure` in `src/lib/server/plan.ts` has no IO. The `computePlan` loader audits the snapshot read, then requires all non-dropped members confirmed and the minimum responder count. It filters by destination, price and all deal-breaker tags and ranks prices descending (ties by option ID).
- `group_max_inr` is a sensitive internal aggregate: never forward it directly to an organiser/group UI. No shared endpoint returns this raw aggregate.
- `getPrivateView` accepts only that member's token and returns their own ceiling, share and spare. Share uses the highest-ranked fitting option, or the group maximum if there are no options. No persisted plan/booking is added; this phase computes against current option data.
- `publish` rechecks readiness inside the database transaction. No private data is stored on `trips`.
- SQL guards mirror the explicit transitions in `src/lib/server/state.ts`. State-changing commands lock the trip before editing members/private inputs. All successful public data operations write a type-only audit row with an empty payload. The database rejects any nonempty event payload. Failed SQL transactions roll back their writes; pure helpers have no audit side effects.

Checks and sample data:

```sh
npm test
npm run lint
npx tsc --noEmit
npm run build
npm run seed:options
npm run check:foundation
```

`seed:options` upserts six Goa and six Da Nang options using fixed sample IDs so reruns do not duplicate them. The notes explicitly label these as illustrative sample data, not live prices or availability. `checked_on` is the current date in Asia/Kolkata.

`check:foundation` exercises the live RPC path using only a newly created synthetic trip, then deletes that exact trip and its temporary audit records. It never prints private answers or tokens. Vitest separately runs the actual migration in embedded Postgres and checks privacy, RLS, plan filters, deferral, reconfirmation, readiness, publication and audit payloads without touching remote data.


## Phase 2 screens

| Route | Audience | Behaviour |
|---|---|---|
| `/` | Shared | Landing and start-trip link |
| `/new` | Shared | Trip setup; at least three different names, including the organiser |
| `/o/[organiser_token]` | Organiser | Trip/invite metadata, names/statuses and confirmation counts only; refreshes every ten seconds |
| `/j/[invite_code]` | Shared invite | Name selection through a Server Action; no member tokens embedded in the page |
| `/m/[member_token]` | Private | Own intake, read-back, explicit confirmation and own confirmed status |

The server layer lives in `src/lib/server`. Client components import only Server Action proxies and type-only DTOs; they never construct or import a Supabase client. The private screens use maroon with cream text and an “only you” pill. Shared screens use cream with maroon text. Reckless and Ivar Text load locally from the supplied design kit using `@font-face`; styling imports `design/tokens.css`.

A read-back confirmation carries its input version. The RPC rejects stale confirmations atomically. Closing the deferral panel without a valid number records DEFERRED; it never counts as confirmation. “Anything else?” is appended to `ideal_day` as `Also: …`. Only the six specified option tags are accepted by the intake action.

The invite/name picker is self-selection, not identity verification. To protect existing private answers, the first selection claims that member link, records a type-only audit event and sets an HttpOnly, SameSite browser cookie. A different invite holder cannot reissue a claimed token or open an existing answer through the name picker. The original private URL remains a bearer credential and works in another browser; keep it private. Invite-only first selection is intended for the requested friend-group flow, not verified identity onboarding.

All pages suppress referrers, including token-bearing paths. Analytics is off unless `NEXT_PUBLIC_POSTHOG_KEY` is set. Its only events are `trip_created`, `invite_copied`, `member_opened`, `deferral_shown` and `member_confirmed`. Autocapture, pageviews, session replay, surveys and feature flags are disabled. The before-send hook drops unapproved events and strips URL/referrer/form properties. No budgets, deal-breakers, notes, trip/member tokens or names are sent.

The READY reveal button is deliberately disabled with “Coming next”; Phase 2 never publishes a plan.

### Browser QA

Run `npm run dev`, then `npm run test:ui`. The script uses 390 × 844 browser contexts, creates a synthetic four-member demo and leaves it for manual testing. It exercises creation, invite/name selection, private intake, deferral, read-back, edit/reconfirm, automatic status refresh, clipboard/share controls, READY reveal state and invalid links. It checks the organiser HTML for every synthetic ceiling and private preference, verifies claimed links cannot be reissued, and checks 48px controls and horizontal overflow. Output URLs and screenshots are written to a temporary QA directory, not committed.

Playwright uses installed Google Chrome on macOS. Otherwise install its browser with `npx playwright install chromium`, or set `CHROME_PATH`. `BASE_URL` and `QA_OUTPUT_DIR` can override the local URL and artifact directory. No real traveller data is needed.
