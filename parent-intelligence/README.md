# Parent Intelligence

A second app in this repository, deployed on its own URL, that builds one profile per family from everything the
school knows about the parents: how they pay, how they deal with the school, how involved they are, what they want
for the child, what worries them, how stable they are and how to talk to them.

It uses **the same database** as the fees app (Neon or any PostgreSQL 13+) and **the same logins**. It reads the fees
tables (parents, students, payments, allocations, calls, promises) and never writes to them; everything it records
lives in its own `pi` schema. The fees app shows the short version of each profile on the parent and call pages.

```
fees-management-system/
├─ db/migrations/20261218000016_parent_intelligence.sql   the pi schema + scoring engine (applied with the fees migrations)
├─ db/seed_parent_intelligence.sql                         demo profiles, PTMs and observations
├─ db/tests/06_parent_intelligence.test.sql                pgTAP tests
├─ src/components/parent-intelligence.tsx                  the card inside the fees app
└─ parent-intelligence/                                    this app (Next.js 16, own package.json)
```

## Run it locally

```bash
# 1. from the repository root: migrations + demo data (fees and parent intelligence)
npm run db:reset

# 2. this app
cd parent-intelligence
cp .env.example .env.local          # same DATABASE_URL as the fees app
npm install
npm run dev                         # http://localhost:3100
```

Logins (password `admin12345`): `admin@school.test`, `neha@school.test` (accountant), `ravi@school.test` (principal),
`pooja@school.test` (caller), `anita@school.test` (class teacher).

## Deploy

Deploy this folder as its own project (Vercel: set the root directory to `parent-intelligence`; Hostinger or a VPS:
`npm ci && npm run build && npm start`). Set:

| Variable | |
| --- | --- |
| `DATABASE_URL` | the fees app's Neon URL (the pooled one is fine) |
| `NEXT_PUBLIC_FEES_URL` | the fees app's URL, for "Fees" links |

In the fees app set `NEXT_PUBLIC_PI_URL` to this app's URL for its "Full profile" links. Apply the migration once
from the repository root with `npm run db:migrate` (it is part of the fees app's migrations). If the fees app connects
as a least-privilege role, run `select public.grant_app_access('<role>')` again afterwards: it now covers `pi` too.

## Who sees what

| | Overview | Families & 360 | Edit profile | Record / PTMs | Sensitive domains |
| --- | --- | --- | --- | --- | --- |
| Admin, Principal | ✓ | ✓ | ✓ | ✓ | ✓ |
| Accountant | ✓ | ✓ | ✓ | ✓ | — |
| Caller | — | ✓ | — | ✓ | — |
| Class teacher | — | — | — | ✓ (classroom & PTM items only) | — |

Sensitive domains are home learning, family stability and life events, and child health. Anyone may record such an
item; only admin and principal can read it back (enforced by row level security and in every `pi.*` function).

## The 14 domains

Identity & household · Socio-economic background · Fee payment behaviour · Involvement in education · Communication ·
Aspirations for the child · Concerns & priorities · Relationship with the school · Responsibility & reliability ·
Home learning environment · Stability & life events · Child-linked signals · Influence & network · Digital adoption.
Consent and the source of every fact (where, seen or told, by whom, when) are the 15th.

Structured facts live in `pi.profiles` and `pi.guardians`. Everything that happens is an **observation**
(`pi.observations`) from a catalogue of ~95 codes (`pi.observation_codes`), each with a domain and a direction
(+2 … −2). PTMs and events (`pi.events`) record attendance as observations.

## How the scores work

All in SQL (`pi.family_scores()`), 0-100, **null when there is no evidence**: nothing is guessed.

- **Payment fingerprint** (`pi.fee_sessions()`): per family and school year, the share paid by each installment's due
  date (+10 grace days), paid within the year, paid after it, amount-weighted days late. It gives the behaviour:
  *pays upfront · on time · fully but late · part, carries the rest · half or less · this year's fees next year ·
  several years owing · has not paid*, from the last closed year; two or more years owing overrides it.
- **Payment reliability**: on time 45 %, completeness 25 %, promptness 10 %, promises kept 20 %, fee observations.
- **Capacity**: the 5-tier scale, else the fees app's economic status, else income band, else upfront payment,
  nudged by "financial issue" call responses and money observations.
- **Willingness**: reliability adjusted by promises and refusals. Capacity × willingness gives the quadrant
  *Can pay · will pay / Can pay · won't pay / Can't pay · wants to / Can't pay · won't pay*.
- **Engagement**: PTM attendance, involvement and child observations (call pick-up only shades it).
- **Satisfaction & trust**, **Responsibility**, **Advocacy**: from their domains (recent observations weigh more,
  half-life one year; few observations stay near 50).
- **Risk of leaving**: TC enquiry or relocation, comparing schools or bad word of mouth, hardship, low trust or
  involvement, several years owing.
- **Confidence**: years of fee history and number of data points. The 360 lists what we can't tell yet and suggests
  how to approach the family (channel, time, the fee conversation for its quadrant, concerns, goals).

`pi.take_snapshot()` (button on the overview) keeps every family's scores for the day, so trends show over time;
schedule it monthly if you like.

## Checks

```bash
npm run typecheck && npm run lint && npm run build     # in parent-intelligence/
npm run db:test                                        # at the root: includes 06_parent_intelligence
```
