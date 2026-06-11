import { Pool } from "pg";
import { log } from "../utils/logger";
import { env } from "./env";

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
});

pool.on("connect", () => {
  log.info("[Database] Successfully connected to PostgreSQL Pool.");
});

pool.on("error", (err: Error) => {
  log.error("[Database] Unexpected PostgreSQL Pool connection error", err);
});

export async function initDB(): Promise<void> {
  const queryText = `
    CREATE SCHEMA IF NOT EXISTS "slack-integration";
    CREATE TABLE IF NOT EXISTS "slack-integration".user_mapping (
      email VARCHAR(255) PRIMARY KEY,
      slack_id VARCHAR(50) NOT NULL
    );
  `;

  const client = await pool.connect();
  try {
    log.info("[Database] Initializing database...");
    await client.query(queryText);
    log.info(
      "[Database] Schema and table `slack-integration.user_mapping` have been created or already exist.",
    );
  } catch (error) {
    log.error(
      "[Database] Error during `slack-integration.user_mapping` table initialization",
      error,
    );
    throw error;
  } finally {
    client.release();
  }
}
