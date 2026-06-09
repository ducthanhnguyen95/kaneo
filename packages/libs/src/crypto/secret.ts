import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const SECRET_PREFIX = "enc:v1:";
const SECRET_ALGORITHM = "aes-256-gcm";
const SECRET_IV_BYTES = 12;

/**
 * Framework-agnostic AES-256-GCM secret helper shared between the Kaneo API
 * (encrypts on save) and the Jira worker (decrypts inside the VPN).
 *
 * Format and key derivation are intentionally identical to the API's
 * notification-preferences secrets so values stay interoperable:
 *   - prefix `enc:v1:`
 *   - key = sha256(NOTIFICATION_SECRET_ENCRYPTION_KEY)
 *   - payload = base64url(iv).base64url(authTag).base64url(ciphertext)
 *
 * Unlike the API copy, this module throws plain `Error`s (no Hono coupling)
 * so it can run in any Node process.
 */

export class SecretEncryptionError extends Error {}

function getSecretEncryptionKey(envKey?: string): Buffer | null {
  const rawKey = (
    envKey ?? process.env.NOTIFICATION_SECRET_ENCRYPTION_KEY
  )?.trim();
  if (!rawKey) {
    return null;
  }

  return createHash("sha256").update(rawKey).digest();
}

function requireSecretEncryptionKey(envKey?: string): Buffer {
  const key = getSecretEncryptionKey(envKey);
  if (!key) {
    throw new SecretEncryptionError(
      "NOTIFICATION_SECRET_ENCRYPTION_KEY is required to encrypt/decrypt secrets",
    );
  }

  return key;
}

function encodePart(value: Buffer) {
  return value.toString("base64url");
}

function decodePart(value: string) {
  return Buffer.from(value, "base64url");
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(SECRET_PREFIX);
}

function isValidEncryptedSecret(value: string, envKey?: string): boolean {
  try {
    decryptSecret(value, envKey);
    return true;
  } catch {
    return false;
  }
}

export function encryptSecret(
  value: string | null | undefined,
  envKey?: string,
): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  if (isEncryptedSecret(value) && isValidEncryptedSecret(value, envKey)) {
    return value;
  }

  const iv = randomBytes(SECRET_IV_BYTES);
  const cipher = createCipheriv(
    SECRET_ALGORITHM,
    requireSecretEncryptionKey(envKey),
    iv,
  );
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${SECRET_PREFIX}${encodePart(iv)}.${encodePart(authTag)}.${encodePart(encrypted)}`;
}

export function decryptSecret(
  value: string | null | undefined,
  envKey?: string,
): string | null | undefined {
  if (value === undefined || value === null || !isEncryptedSecret(value)) {
    return value;
  }

  const payload = value.slice(SECRET_PREFIX.length);
  const [iv, authTag, encrypted] = payload.split(".");

  if (!iv || !authTag || !encrypted) {
    throw new SecretEncryptionError("Invalid encrypted secret payload");
  }

  try {
    const decipher = createDecipheriv(
      SECRET_ALGORITHM,
      requireSecretEncryptionKey(envKey),
      decodePart(iv),
    );
    decipher.setAuthTag(decodePart(authTag));

    return Buffer.concat([
      decipher.update(decodePart(encrypted)),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    if (error instanceof SecretEncryptionError) {
      throw error;
    }
    throw new SecretEncryptionError("Failed to decrypt secret");
  }
}
