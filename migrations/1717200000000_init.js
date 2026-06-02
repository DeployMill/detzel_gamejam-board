// Loaded as an ES module ("type":"module" in package.json) — use `export const`,
// not CommonJS `exports.up`. Raw SQL keeps the Better Auth tables byte-exact:
// Better Auth's adapter queries quoted camelCase columns, so they must be created
// with that exact case.

export const up = (pgm) => {
  // ---- Better Auth core tables (schema generated from better-auth getAuthTables) ----
  pgm.sql(`
    CREATE TABLE "user" (
      "id" text PRIMARY KEY,
      "name" text NOT NULL,
      "email" text NOT NULL UNIQUE,
      "emailVerified" boolean NOT NULL DEFAULT false,
      "image" text,
      "createdAt" timestamp NOT NULL DEFAULT now(),
      "updatedAt" timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE "session" (
      "id" text PRIMARY KEY,
      "expiresAt" timestamp NOT NULL,
      "token" text NOT NULL UNIQUE,
      "createdAt" timestamp NOT NULL DEFAULT now(),
      "updatedAt" timestamp NOT NULL DEFAULT now(),
      "ipAddress" text,
      "userAgent" text,
      "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
    );

    CREATE TABLE "account" (
      "id" text PRIMARY KEY,
      "accountId" text NOT NULL,
      "providerId" text NOT NULL,
      "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
      "accessToken" text,
      "refreshToken" text,
      "idToken" text,
      "accessTokenExpiresAt" timestamp,
      "refreshTokenExpiresAt" timestamp,
      "scope" text,
      "password" text,
      "createdAt" timestamp NOT NULL DEFAULT now(),
      "updatedAt" timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE "verification" (
      "id" text PRIMARY KEY,
      "identifier" text NOT NULL,
      "value" text NOT NULL,
      "expiresAt" timestamp NOT NULL,
      "createdAt" timestamp NOT NULL DEFAULT now(),
      "updatedAt" timestamp NOT NULL DEFAULT now()
    );

    CREATE INDEX "session_userId_idx" ON "session" ("userId");
    CREATE INDEX "account_userId_idx" ON "account" ("userId");
  `);

  // ---- Application tables ----
  pgm.sql(`
    CREATE TABLE ideas (
      id          bigserial PRIMARY KEY,
      title       text NOT NULL,
      pitch       text NOT NULL,
      genre       text,
      platform    text NOT NULL DEFAULT 'web',     -- 'web' | 'mobile' | 'both'
      source      text NOT NULL DEFAULT 'agent',   -- who/what seeded it
      status      text NOT NULL DEFAULT 'open',    -- 'open' | 'won' | 'archived'
      created_at  timestamptz NOT NULL DEFAULT now()
    );

    -- One vote per (idea, user). Votes are the single source of truth for tallies.
    CREATE TABLE votes (
      idea_id     bigint NOT NULL REFERENCES ideas (id) ON DELETE CASCADE,
      user_id     text   NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (idea_id, user_id)
    );
    CREATE INDEX votes_user_idx ON votes (user_id);

    -- The daily-selected winner. One row per calendar day (idempotent selection).
    CREATE TABLE daily_winners (
      win_date    date PRIMARY KEY,
      idea_id     bigint NOT NULL REFERENCES ideas (id),
      vote_count  integer NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX ideas_status_idx ON ideas (status);
  `);
};

export const down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS daily_winners;
    DROP TABLE IF EXISTS votes;
    DROP TABLE IF EXISTS ideas;
    DROP TABLE IF EXISTS "verification";
    DROP TABLE IF EXISTS "session";
    DROP TABLE IF EXISTS "account";
    DROP TABLE IF EXISTS "user";
  `);
};
