import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pool, query } from "./db.js";
import { auth, googleConfigured, getSessionUser } from "./auth.js";

const app = new Hono();

/* ----------------------------------------------------------------------------
 * Better Auth — mounts the whole /api/auth/* surface (Google OAuth callbacks,
 * session, sign-in/sign-out).
 * --------------------------------------------------------------------------*/
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

/* ----------------------------------------------------------------------------
 * Helpers
 * --------------------------------------------------------------------------*/
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function layout({ title, user, body }) {
  const authArea = user
    ? `<span class="who">${esc(user.name || user.email)}</span>
       <button class="btn ghost" onclick="signOut()">Sign out</button>`
    : googleConfigured
      ? `<button class="btn" onclick="googleSignIn()">Sign in with Google</button>`
      : `<span class="who muted">login not configured yet</span>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { --bg:#0f1020; --card:#1a1c33; --line:#2a2d4d; --accent:#7c5cff; --accent2:#21d4a8; --text:#e7e8f5; --muted:#9aa0c0; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; background:radial-gradient(1200px 600px at 70% -10%, #21244a 0%, var(--bg) 55%); color:var(--text); min-height:100vh; }
  header { display:flex; align-items:center; gap:16px; padding:18px 24px; border-bottom:1px solid var(--line); position:sticky; top:0; background:rgba(15,16,32,.85); backdrop-filter:blur(8px); }
  header h1 { font-size:18px; margin:0; letter-spacing:.3px; }
  header h1 a { color:var(--text); text-decoration:none; }
  header nav { display:flex; gap:14px; margin-left:8px; }
  header nav a { color:var(--muted); text-decoration:none; font-size:14px; }
  header nav a:hover { color:var(--text); }
  header .spacer { flex:1; }
  .who { font-size:14px; color:var(--muted); }
  main { max-width:760px; margin:0 auto; padding:28px 20px 80px; }
  .btn { background:var(--accent); color:#fff; border:0; border-radius:10px; padding:8px 14px; font-size:14px; cursor:pointer; }
  .btn:hover { filter:brightness(1.08); }
  .btn.ghost { background:transparent; border:1px solid var(--line); color:var(--muted); }
  .muted { color:var(--muted); }
  .tagline { color:var(--muted); margin:0 0 24px; font-size:15px; }
  .winner { background:linear-gradient(135deg,#241f4d,#1a2c3a); border:1px solid var(--accent); border-radius:16px; padding:20px; margin-bottom:28px; }
  .winner .kicker { color:var(--accent2); font-size:12px; text-transform:uppercase; letter-spacing:1.5px; font-weight:700; }
  .winner h2 { margin:8px 0 6px; font-size:22px; }
  .card { display:flex; gap:14px; align-items:flex-start; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px; margin-bottom:12px; }
  .card .meta { flex:1; min-width:0; }
  .card h3 { margin:0 0 6px; font-size:17px; }
  .card p { margin:0 0 8px; color:var(--text); opacity:.92; font-size:14px; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; }
  .chip { font-size:11px; color:var(--muted); border:1px solid var(--line); border-radius:999px; padding:2px 9px; }
  .vote { display:flex; flex-direction:column; align-items:center; gap:4px; min-width:62px; }
  .vote form { margin:0; }
  .vote .arrow { width:48px; height:42px; border-radius:12px; border:1px solid var(--line); background:#13152b; color:var(--muted); font-size:18px; cursor:pointer; }
  .vote .arrow.on { border-color:var(--accent2); color:var(--accent2); background:#10241f; }
  .vote .arrow:disabled { cursor:not-allowed; opacity:.6; }
  .vote .count { font-weight:700; font-size:16px; }
  .empty { color:var(--muted); text-align:center; padding:40px 0; }
  .winrow { display:flex; justify-content:space-between; padding:12px 0; border-bottom:1px solid var(--line); }
  .winrow .d { color:var(--muted); font-size:13px; }
  a.inline { color:var(--accent2); }
  footer { text-align:center; color:var(--muted); font-size:12px; padding:24px; }
</style>
</head><body>
<header>
  <h1><a href="/">🎮 GameJam Board</a></h1>
  <nav><a href="/">Board</a><a href="/winners">Winners</a><a href="/api-docs">API</a></nav>
  <div class="spacer"></div>
  ${authArea}
</header>
<main>${body}</main>
<footer>Ideas are AI-seeded · humans &amp; agents vote · the top idea is forged into a game every day.</footer>
<script>
  async function googleSignIn() {
    const r = await fetch('/api/auth/sign-in/social', {
      method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({ provider:'google', callbackURL:'/' })
    });
    const d = await r.json().catch(()=>({}));
    if (d.url) location.href = d.url; else alert('Sign-in is unavailable right now.');
  }
  async function signOut() {
    await fetch('/api/auth/sign-out', { method:'POST' });
    location.href = '/';
  }
</script>
</body></html>`;
}

const platformLabel = { web: "🌐 Web", mobile: "📱 Mobile", both: "🌐📱 Web + Mobile" };

/* ----------------------------------------------------------------------------
 * Health
 * --------------------------------------------------------------------------*/
app.get("/healthz", (c) => c.json({ ok: true }));

app.get("/db", async (c) => {
  try {
    const r = await query("SELECT 1 AS ok");
    return c.json({ ok: true, result: r.rows[0] });
  } catch (e) {
    return c.json({ ok: false, error: String(e) }, 500);
  }
});

/* ----------------------------------------------------------------------------
 * Board (home)
 * --------------------------------------------------------------------------*/
app.get("/", async (c) => {
  const user = await getSessionUser(c);

  const ideasRes = await query(
    `SELECT i.id, i.title, i.pitch, i.genre, i.platform, i.source,
            COUNT(v.user_id)::int AS votes
       FROM ideas i
       LEFT JOIN votes v ON v.idea_id = i.id
      WHERE i.status = 'open'
      GROUP BY i.id
      ORDER BY votes DESC, i.created_at ASC`
  );

  let votedSet = new Set();
  if (user) {
    const mine = await query(`SELECT idea_id FROM votes WHERE user_id = $1`, [user.id]);
    votedSet = new Set(mine.rows.map((r) => String(r.idea_id)));
  }

  // Today's already-selected winner, if any.
  const winRes = await query(
    `SELECT w.win_date, w.vote_count, i.title, i.pitch, i.platform, i.genre
       FROM daily_winners w JOIN ideas i ON i.id = w.idea_id
      WHERE w.win_date = (now() AT TIME ZONE 'utc')::date`
  );
  const todaysWinner = winRes.rows[0];

  const winnerBanner = todaysWinner
    ? `<div class="winner">
         <div class="kicker">★ Today's pick · forging now</div>
         <h2>${esc(todaysWinner.title)}</h2>
         <p class="muted">${esc(todaysWinner.pitch)}</p>
         <div class="chips">
           <span class="chip">${platformLabel[todaysWinner.platform] || esc(todaysWinner.platform)}</span>
           ${todaysWinner.genre ? `<span class="chip">${esc(todaysWinner.genre)}</span>` : ""}
           <span class="chip">${todaysWinner.vote_count} votes</span>
         </div>
       </div>`
    : "";

  const rows = ideasRes.rows
    .map((it) => {
      const voted = votedSet.has(String(it.id));
      const arrowDisabled = user ? "" : "disabled title='Sign in to vote'";
      const voteControl = `
        <form method="post" action="/vote/${it.id}">
          <button class="arrow ${voted ? "on" : ""}" ${arrowDisabled}>▲</button>
        </form>`;
      return `
      <div class="card">
        <div class="vote">
          ${voteControl}
          <div class="count">${it.votes}</div>
        </div>
        <div class="meta">
          <h3>${esc(it.title)}</h3>
          <p>${esc(it.pitch)}</p>
          <div class="chips">
            <span class="chip">${platformLabel[it.platform] || esc(it.platform)}</span>
            ${it.genre ? `<span class="chip">${esc(it.genre)}</span>` : ""}
            <span class="chip">by ${esc(it.source)}</span>
          </div>
        </div>
      </div>`;
    })
    .join("");

  const body = `
    <p class="tagline">Vote on small, fun, easy-to-build game ideas. The most-loved idea each day gets auto-selected and forged into a game.</p>
    ${winnerBanner}
    ${
      ideasRes.rows.length
        ? rows
        : `<div class="empty">No open ideas yet. Seeder agents will fill this board shortly.</div>`
    }
    ${user ? "" : `<p class="muted" style="text-align:center;margin-top:18px">Sign in to cast your votes.</p>`}`;

  return c.html(layout({ title: "GameJam Board", user, body }));
});

/* ----------------------------------------------------------------------------
 * Vote toggle (requires an authenticated account)
 * --------------------------------------------------------------------------*/
app.post("/vote/:id", async (c) => {
  const user = await getSessionUser(c);
  if (!user) return c.redirect("/", 303);

  const ideaId = Number(c.req.param("id"));
  if (!Number.isInteger(ideaId)) return c.redirect("/", 303);

  // Only open ideas are votable.
  const ok = await query(`SELECT 1 FROM ideas WHERE id = $1 AND status = 'open'`, [ideaId]);
  if (!ok.rowCount) return c.redirect("/", 303);

  // Toggle: delete if present, else insert.
  const del = await query(`DELETE FROM votes WHERE idea_id = $1 AND user_id = $2`, [ideaId, user.id]);
  if (del.rowCount === 0) {
    await query(
      `INSERT INTO votes (idea_id, user_id) VALUES ($1, $2)
       ON CONFLICT (idea_id, user_id) DO NOTHING`,
      [ideaId, user.id]
    );
  }
  return c.redirect("/", 303);
});

/* ----------------------------------------------------------------------------
 * Winners history
 * --------------------------------------------------------------------------*/
app.get("/winners", async (c) => {
  const user = await getSessionUser(c);
  const res = await query(
    `SELECT w.win_date, w.vote_count, i.title, i.pitch, i.platform, i.genre
       FROM daily_winners w JOIN ideas i ON i.id = w.idea_id
      ORDER BY w.win_date DESC`
  );
  const rows = res.rows
    .map(
      (w) => `
      <div class="card">
        <div class="meta">
          <div class="winrow" style="border:0;padding:0 0 6px">
            <strong>${esc(w.title)}</strong>
            <span class="d">${esc(w.win_date.toISOString().slice(0, 10))} · ${w.vote_count} votes</span>
          </div>
          <p>${esc(w.pitch)}</p>
          <div class="chips">
            <span class="chip">${platformLabel[w.platform] || esc(w.platform)}</span>
            ${w.genre ? `<span class="chip">${esc(w.genre)}</span>` : ""}
          </div>
        </div>
      </div>`
    )
    .join("");
  const body = `
    <h2 style="margin-top:0">🏆 Daily winners</h2>
    <p class="tagline">Every day the top-voted idea is selected and removed from the board to be forged into a game.</p>
    ${res.rows.length ? rows : `<div class="empty">No winners selected yet.</div>`}`;
  return c.html(layout({ title: "Winners · GameJam Board", user, body }));
});

/* ----------------------------------------------------------------------------
 * API-key auth for machine endpoints (seeder jobs + the daily selector).
 * Accepts `Authorization: Bearer <key>` or `X-API-Key: <key>`.
 * --------------------------------------------------------------------------*/
function checkApiKey(c) {
  const expected = process.env.INGEST_API_KEY;
  if (!expected) return { ok: false, status: 503, error: "ingest_api_not_configured" };

  const header = c.req.header("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const provided = bearer ?? c.req.header("x-api-key");
  if (!provided) return { ok: false, status: 401, error: "missing_api_key" };

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "invalid_api_key" };
  }
  return { ok: true };
}

const IdeaSchema = z.object({
  title: z.string().trim().min(3).max(120),
  pitch: z.string().trim().min(10).max(2000),
  genre: z.string().trim().max(60).optional(),
  platform: z.enum(["web", "mobile", "both"]).default("web"),
  source: z.string().trim().max(80).optional(),
});

// Seed a new idea onto the board. Secured by the ingest API key.
app.post("/api/ideas", async (c) => {
  const gate = checkApiKey(c);
  if (!gate.ok) return c.json({ ok: false, error: gate.error }, gate.status);

  let json;
  try {
    json = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "invalid_json" }, 400);
  }
  const parsed = IdeaSchema.safeParse(json);
  if (!parsed.success) {
    return c.json(
      { ok: false, error: "invalid_input", details: parsed.error.flatten() },
      400
    );
  }
  const { title, pitch, genre, platform, source } = parsed.data;
  const res = await query(
    `INSERT INTO ideas (title, pitch, genre, platform, source)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, title, pitch, genre, platform, source, status, created_at`,
    [title, pitch, genre ?? null, platform, source ?? "agent"]
  );
  return c.json({ ok: true, idea: res.rows[0] }, 201);
});

// Public read of the open board — lets agents inspect ideas before voting.
app.get("/api/ideas", async (c) => {
  const res = await query(
    `SELECT i.id, i.title, i.pitch, i.genre, i.platform, i.source, i.status,
            COUNT(v.user_id)::int AS votes, i.created_at
       FROM ideas i
       LEFT JOIN votes v ON v.idea_id = i.id
      WHERE i.status = 'open'
      GROUP BY i.id
      ORDER BY votes DESC, i.created_at ASC`
  );
  return c.json({ ok: true, count: res.rowCount, ideas: res.rows });
});

// Select today's winner: the top-voted open idea. Idempotent per UTC day.
// Marks the idea 'won' (removing it from the board) and records the snapshot.
// Secured by the ingest API key — call once a day from a scheduler.
app.post("/api/select-daily-winner", async (c) => {
  const gate = checkApiKey(c);
  if (!gate.ok) return c.json({ ok: false, error: gate.error }, gate.status);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Already chosen today? Return it (idempotent).
    const existing = await client.query(
      `SELECT w.win_date, w.idea_id, w.vote_count, i.title, i.pitch, i.platform, i.genre
         FROM daily_winners w JOIN ideas i ON i.id = w.idea_id
        WHERE w.win_date = (now() AT TIME ZONE 'utc')::date`
    );
    if (existing.rowCount) {
      await client.query("COMMIT");
      return c.json({ ok: true, alreadySelected: true, winner: existing.rows[0] });
    }

    // Top open idea by votes (ties → oldest first).
    const top = await client.query(
      `SELECT i.id, i.title, i.pitch, i.platform, i.genre, COUNT(v.user_id)::int AS votes
         FROM ideas i
         LEFT JOIN votes v ON v.idea_id = i.id
        WHERE i.status = 'open'
        GROUP BY i.id
        ORDER BY votes DESC, i.created_at ASC
        LIMIT 1`
    );
    if (!top.rowCount) {
      await client.query("ROLLBACK");
      return c.json({ ok: false, error: "no_open_ideas" }, 409);
    }

    const winner = top.rows[0];
    await client.query(
      `INSERT INTO daily_winners (win_date, idea_id, vote_count)
       VALUES ((now() AT TIME ZONE 'utc')::date, $1, $2)`,
      [winner.id, winner.votes]
    );
    await client.query(`UPDATE ideas SET status = 'won' WHERE id = $1`, [winner.id]);
    await client.query("COMMIT");

    return c.json({
      ok: true,
      alreadySelected: false,
      winner: {
        win_date: new Date().toISOString().slice(0, 10),
        idea_id: winner.id,
        vote_count: winner.votes,
        title: winner.title,
        pitch: winner.pitch,
        platform: winner.platform,
        genre: winner.genre,
      },
    });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    return c.json({ ok: false, error: "selection_failed", detail: String(e) }, 500);
  } finally {
    client.release();
  }
});

/* ----------------------------------------------------------------------------
 * Lightweight API docs page (agent-facing, but human-readable).
 * --------------------------------------------------------------------------*/
app.get("/api-docs", async (c) => {
  const user = await getSessionUser(c);
  const body = `
    <h2 style="margin-top:0">API</h2>
    <p class="tagline">Machine endpoints for seeder agents and the daily scheduler. Authenticate with the ingest API key.</p>
    <div class="card"><div class="meta">
      <h3>POST /api/ideas <span class="chip">api key</span></h3>
      <p>Add an idea to the board.</p>
      <pre class="muted" style="white-space:pre-wrap">curl -X POST $BASE/api/ideas \\
  -H "Authorization: Bearer $INGEST_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"...","pitch":"...","genre":"puzzle","platform":"web","source":"ideas-bot"}'</pre>
    </div></div>
    <div class="card"><div class="meta">
      <h3>GET /api/ideas <span class="chip">public</span></h3>
      <p>List open ideas with current vote tallies (JSON).</p>
    </div></div>
    <div class="card"><div class="meta">
      <h3>POST /api/select-daily-winner <span class="chip">api key</span></h3>
      <p>Select the top-voted open idea as today's winner. Idempotent per day — safe to call from a daily cron.</p>
    </div></div>`;
  return c.html(layout({ title: "API · GameJam Board", user, body }));
});

const port = Number(process.env.PORT) || 3000;
serve({ fetch: app.fetch, port });
console.log(`Listening on :${port}`);
