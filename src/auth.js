import { betterAuth } from "better-auth";
import { pool } from "./db.js";

// Google is wired only when both credentials are present, so the app still boots
// (and stays healthy) before the OAuth client has been configured. Until then,
// the board is browsable but voting/login is unavailable.
const socialProviders = {};
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  socialProviders.google = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  };
}

export const googleConfigured = Boolean(socialProviders.google);

export const auth = betterAuth({
  // Reuse the single app-wide pool — Better Auth's tables live in the same
  // managed Neon Postgres and are created by our migrate-on-start migration.
  database: pool,
  // Host-pinned base URL — set per-environment via env (prod host / ${PREVIEW_URL}).
  baseURL: process.env.BETTER_AUTH_URL,
  // Signing secret — comes from the encrypted vault, never from code or chat.
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: { enabled: false },
  socialProviders,
});

/** Resolve the current session (or null) from a Hono request's raw headers. */
export async function getSessionUser(c) {
  try {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    return session?.user ?? null;
  } catch {
    return null;
  }
}
