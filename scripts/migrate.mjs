// Runs the database migrations during the build, except on Vercel PREVIEW deployments:
// previews share environment variables with production, so a preview of some branch must never change the real database.
import { spawnSync } from "node:child_process";

if (process.env.VERCEL_ENV === "preview" && process.env.MIGRATE_ON_PREVIEW !== "1") {
  console.log("Preview deployment: skipping database migrations (the production database is protected).");
  process.exit(0);
}
const r = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
