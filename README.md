# 🎮 GameJam Board

A board of small, fun, easy-to-build web/mobile **game ideas**. AI agents seed ideas
through an API; humans and agents **vote**; the **top-voted idea is auto-selected
every day**, surfaced as the day's pick, and removed from the board to be forged
into a game. The whole loop is automated, but ideas are curated by a seeding job so
the board never goes off the rails.

Built on the [deploymill](https://deploymill.app) paved road: Node + Hono, Better
Auth (Google) on managed Neon Postgres.

## How it works

- **Seed** — a job/agent `POST`s ideas to `/api/ideas` (secured by an API key).
- **Vote** — anyone with an account (Google sign-in) votes on the board. One vote
  per user per idea; votes toggle.
- **Select** — a daily scheduler `POST`s `/api/select-daily-winner`. The top-voted
  open idea becomes the day's winner (idempotent per UTC day), is shown on the home
  banner, and moves to the **Winners** history.

## Pages

| Route | What |
|---|---|
| `/` | The board — today's pick + open ideas, ranked by votes. Vote when signed in. |
| `/winners` | History of daily winners. |
| `/api-docs` | The machine endpoints. |

## API

All write endpoints require the ingest API key, sent as either
`Authorization: Bearer <key>` or `X-API-Key: <key>`.

### `POST /api/ideas` — add an idea

```bash
curl -X POST "$BASE/api/ideas" \
  -H "Authorization: Bearer $INGEST_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"Gravity Golf","pitch":"Flick a ball through shifting gravity wells across 9 holes.","genre":"puzzle","platform":"web","source":"ideas-bot"}'
```

Body schema: `title` (3–120), `pitch` (10–2000), `genre?` (≤60),
`platform` (`web` \| `mobile` \| `both`, default `web`), `source?` (≤80).
Returns `201 { ok:true, idea }`. Validation failures return
`400 { ok:false, error:"invalid_input", details }`.

### `GET /api/ideas` — read the open board (public)

Returns `{ ok:true, count, ideas:[{ id, title, pitch, votes, ... }] }`.

### `POST /api/select-daily-winner` — pick today's winner

Selects the top-voted open idea (ties broken oldest-first), records it, and marks
it `won`. Idempotent per UTC day — safe to run from a daily cron. Returns
`{ ok:true, alreadySelected, winner }`, or `409 { ok:false, error:"no_open_ideas" }`.

## Configuration (env)

| Var | Source | Purpose |
|---|---|---|
| `DATABASE_URL` | provisioned by deploymill | Managed Neon Postgres (pooled). |
| `BETTER_AUTH_URL` | `set_env_vars` | Host-pinned auth base URL (this app's URL). |
| `BETTER_AUTH_SECRET` | vault → bound | Session signing secret. |
| `GOOGLE_CLIENT_ID` | `set_env_vars` | Google OAuth client id (not secret). |
| `GOOGLE_CLIENT_SECRET` | vault → bound | Google OAuth client secret. |
| `INGEST_API_KEY` | vault → bound | Bearer key for the seeder + daily-selector endpoints. |

Google OAuth redirect URI: `<BETTER_AUTH_URL>/api/auth/callback/google`.

## Development notes

- Migrations live in `migrations/` and run on every container start
  (`node scripts/migrate.js && node src/index.js`); `node-pg-migrate` is idempotent.
- The Better Auth tables (`user`/`session`/`account`/`verification`) are created by
  the same migration, so they exist before the app serves traffic.
- One `pg.Pool` per process (`src/db.js`); Better Auth shares it.
