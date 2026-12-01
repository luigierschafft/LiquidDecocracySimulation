# Autopoietic Agora (Liquid Democracy Auroville)

Community decision platform for Auroville: topics → statements & pro/contra arguments → proposals → voting with liquid delegation → execution plan.

**Stack:** Next.js 14 (App Router) · Supabase (Postgres, Auth, RLS) · Tailwind · Groq for AI modules · hosted on Vercel.

## Run the app locally

```bash
npm install
cp .env.example .env.local   # fill in Supabase URL + anon key (+ GROQ_API_KEY for AI modules)
npm run dev                  # http://localhost:3000
```

Database: `supabase/schema.sql` (base) + `supabase/migrations/*` (apply with `npx supabase db push`).

## Persona simulation & bug check

Simulated community members (LLM personas) use the real platform, so the platform can be tested without involving many real people.
See **[sim/README.md](sim/README.md)** (German).

```bash
npm run sim:offline   # try it without database and AI
npm run sim:check     # security & bug check against a test database
npm run sim:run       # personas use the platform
```

Latest bug check: [docs/bugcheck.md](docs/bugcheck.md).

## Docs

- `docs/ersteversionplan.md` – first version plan (German)
- `docs/system-architecture.md` – architecture
- `docs/modules.md` – module list
