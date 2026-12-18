import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { capabilities, SERVER_VERSION } from "../lib/capabilities";

export const healthRoutes = new Hono();

/** GET /api/health（公开）：只报告 configured true/false，不泄露值。 */
healthRoutes.get("/", async (c) => {
  let database: "up" | "down" = "up";
  try {
    await getDb().execute(sql`SELECT 1`);
  } catch {
    database = "down";
  }
  return c.json({
    ok: database === "up",
    database,
    capabilities: capabilities(),
    version: SERVER_VERSION,
  });
});
