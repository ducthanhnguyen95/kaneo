type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const CURRENT_LOG_LEVEL =
  (process.env.LOG_LEVEL as LogLevel) ||
  (process.env.NODE_ENV === "production"
    ? "info"
    : process.env.NODE_ENV === "test"
      ? "warn"
      : "debug");

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[CURRENT_LOG_LEVEL];
}

function formatMessage(
  level: LogLevel,
  message: string,
  meta?: unknown,
): string {
  const timestamp = new Date().toISOString();
  if (process.env.NODE_ENV === "production") {
    return JSON.stringify({
      timestamp,
      level,
      message,
      ...(meta ? { meta } : {}),
    });
  }

  const colors = {
    debug: "\x1b[36m",
    info: "\x1b[32m",
    warn: "\x1b[33m",
    error: "\x1b[31m",
  };
  const reset = "\x1b[0m";
  const color = colors[level] || reset;
  const metaStr = meta ? ` ${JSON.stringify(meta, null, 2)}` : "";
  return `[${timestamp}] ${color}${level.toUpperCase()}${reset}: ${message}${metaStr}`;
}

export const log = {
  debug(message: string, meta?: unknown) {
    if (shouldLog("debug")) {
      console.debug(formatMessage("debug", message, meta));
    }
  },
  info(message: string, meta?: unknown) {
    if (shouldLog("info")) {
      console.info(formatMessage("info", message, meta));
    }
  },
  warn(message: string, meta?: unknown) {
    if (shouldLog("warn")) {
      console.warn(formatMessage("warn", message, meta));
    }
  },
  error(message: string, rawError?: unknown, rawMeta?: unknown) {
    if (shouldLog("error")) {
      let errorMessage = message;
      let errorStack: string | undefined;
      let meta = rawMeta;

      if (rawError instanceof Error) {
        errorMessage = `${message}: ${rawError.message}`;
        errorStack = rawError.stack;
      } else if (rawError) {
        if (typeof rawError === "object" && !rawMeta) {
          meta = rawError;
        } else {
          errorMessage = `${message}: ${typeof rawError === "object" ? JSON.stringify(rawError) : String(rawError)}`;
        }
      }

      const combinedMeta = {
        ...(errorStack ? { stack: errorStack } : {}),
        ...(meta && typeof meta === "object"
          ? (meta as Record<string, unknown>)
          : {}),
      };

      console.error(
        formatMessage(
          "error",
          errorMessage,
          Object.keys(combinedMeta).length ? combinedMeta : undefined,
        ),
      );
    }
  },
};
