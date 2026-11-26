// Prisma configuration (Prisma 7+).
//
// The database connection string comes from the DATABASE_URL environment
// variable. Treat it as a secret: placeholders only in .env.example, real
// values only in local .env.local (gitignored) or the deployment target.
//
// Prisma 7's `env()` helper reads the process environment only — it does
// not load `.env.local`, the file the README tells a developer to fill in.
// Without the load below, `prisma generate`, `prisma validate` and
// `npm run build` (which starts with `prisma generate`) fail for a fresh
// developer who followed the documented setup and exported nothing.
// Loading `.env.local` here fixes that with no new dependency:
// `process.loadEnvFile` is built into Node (>= 22.6; the project requires
// >= 22.12) and never overrides a variable that is already set, so CI and
// deployment environments keep winning over the local file.

import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

if (!process.env.DATABASE_URL && existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
