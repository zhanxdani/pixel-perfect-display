import { defineConfig } from "drizzle-kit";

// drizzle/migrations is a frozen archive of the migrations applied before the
// move to our own Supabase project: new migrations go to supabase/migrations
// (docs/deploy.md, «База»), not through drizzle-kit.
export default defineConfig({
  dialect: "postgresql",
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
