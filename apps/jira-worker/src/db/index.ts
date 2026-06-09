import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { workerConfig } from "../config";
import * as schema from "./schema";

export const pool = new Pool({
  connectionString: workerConfig.databaseUrl,
});

export const db = drizzle(pool, { schema });

export type Database = typeof db;
