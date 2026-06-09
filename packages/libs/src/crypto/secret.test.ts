import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  SecretEncryptionError,
} from "./secret";

const KEY = "test-encryption-key-0123456789";

describe("secret crypto", () => {
  it("round-trips a plaintext value", () => {
    const token = "my-jira-api-token";
    const encrypted = encryptSecret(token, KEY);

    expect(encrypted).toBeDefined();
    expect(encrypted).not.toBe(token);
    expect(isEncryptedSecret(encrypted as string)).toBe(true);
    expect(decryptSecret(encrypted, KEY)).toBe(token);
  });

  it("produces a different ciphertext each time (random IV)", () => {
    const a = encryptSecret("same-value", KEY);
    const b = encryptSecret("same-value", KEY);

    expect(a).not.toBe(b);
    expect(decryptSecret(a, KEY)).toBe("same-value");
    expect(decryptSecret(b, KEY)).toBe("same-value");
  });

  it("passes through null and undefined unchanged", () => {
    expect(encryptSecret(null, KEY)).toBeNull();
    expect(encryptSecret(undefined, KEY)).toBeUndefined();
    expect(decryptSecret(null, KEY)).toBeNull();
    expect(decryptSecret(undefined, KEY)).toBeUndefined();
  });

  it("does not double-encrypt an already-encrypted value", () => {
    const encrypted = encryptSecret("token", KEY) as string;
    expect(encryptSecret(encrypted, KEY)).toBe(encrypted);
  });

  it("throws when the encryption key is missing", () => {
    expect(() => encryptSecret("token", "")).toThrow(SecretEncryptionError);
  });

  it("fails to decrypt with the wrong key", () => {
    const encrypted = encryptSecret("token", KEY);
    expect(() => decryptSecret(encrypted, "another-key")).toThrow(
      SecretEncryptionError,
    );
  });
});
