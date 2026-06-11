import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  APP_URL: z.string().url("APP_URL must be a valid URL"),
  SLACK_BOT_TOKEN: z.string().min(1, "SLACK_BOT_TOKEN is required"),
  SLACK_SIGNING_SECRET: z.string().min(1, "SLACK_SIGNING_SECRET is required"),
  SLACK_APP_TOKEN: z.string().min(1, "SLACK_APP_TOKEN is required"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  KANEO_API_URL: z
    .string()
    .url("KANEO_API_URL must be a valid URL")
    .optional()
    .or(z.literal("")),
  KANEO_API_KEY: z.string().optional(),
  DB_SSL: z.enum(["true", "false"]).default("false"),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
});

const parseResult = envSchema.safeParse(process.env);

if (!parseResult.success) {
  console.error(
    "❌ Invalid environment variables:",
    parseResult.error.format(),
  );
  process.exit(1);
}

export const env = parseResult.data;

export function getAppPort(): number {
  if (process.env.PORT) {
    return Number.parseInt(process.env.PORT, 10);
  }
  try {
    const url = new URL(env.APP_URL);
    if (url.port) {
      return Number.parseInt(url.port, 10);
    }
  } catch {}
  return 3000;
}
