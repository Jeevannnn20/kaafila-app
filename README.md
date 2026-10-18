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

The scaffold uses the Next.js App Router, TypeScript, Tailwind and ESLint. No Kaafila product screens or database migrations have been added yet.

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
