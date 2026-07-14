import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAvatarImageUrl,
  getStoredAvatarReference,
  isCurrentAvatarRequest,
  validateAvatarObjectMetadata,
} from "../../../apps/api/src/avatar";
import {
  assertAvatarKeyMatchesUser,
  assertAvatarPendingKeyMatchesUser,
  buildAvatarFinalObjectKey,
  buildAvatarFinalObjectKeyPrefix,
  buildAvatarObjectKeyPrefix,
  buildAvatarPendingObjectKey,
  buildAvatarPendingObjectKeyPrefix,
  getAvatarPendingVersionFromObjectKey,
  getAvatarVersionFromObjectKey,
  isAvatarContentType,
  MAX_AVATAR_UPLOAD_BYTES,
  validateAvatarUploadInput,
} from "../../../apps/api/src/storage/s3";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "avatar-test-signing-secret-with-32-characters");
  vi.stubEnv("KANEO_API_URL", "https://api.example.test/api");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("avatar upload helpers", () => {
  it("only accepts the supported avatar image types", () => {
    expect(isAvatarContentType("image/jpeg")).toBe(true);
    expect(isAvatarContentType("IMAGE/PNG")).toBe(true);
    expect(isAvatarContentType("image/webp")).toBe(true);
    expect(isAvatarContentType("image/avif")).toBe(true);
    expect(isAvatarContentType("image/svg+xml")).toBe(false);
    expect(isAvatarContentType("image/jpg")).toBe(false);

    expect(() => validateAvatarUploadInput("image/svg+xml", 100)).toThrow(
      "Avatar uploads must be JPEG, PNG, WebP, or AVIF images.",
    );
    expect(() => validateAvatarUploadInput("image/png", 0)).toThrow(
      "Avatar upload size must be greater than zero.",
    );
    expect(() =>
      validateAvatarUploadInput("image/png", MAX_AVATAR_UPLOAD_BYTES + 1),
    ).toThrow("Avatar upload exceeds the maximum upload size of 2MB.");
    expect(() =>
      validateAvatarUploadInput("image/png", MAX_AVATAR_UPLOAD_BYTES),
    ).not.toThrow();
  });

  it("separates presigned pending objects from immutable final avatar objects", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_717_171_717_000);

    const pendingKey = buildAvatarPendingObjectKey({
      userId: "User 1",
      filename: "profile.png",
      contentType: "image/webp",
    });
    const finalKey = buildAvatarFinalObjectKey({
      userId: "User 1",
      contentType: "image/webp",
    });

    expect(buildAvatarObjectKeyPrefix("User 1")).toBe("avatars/user-1");
    expect(buildAvatarPendingObjectKeyPrefix("User 1")).toBe(
      "avatars/user-1/pending",
    );
    expect(buildAvatarFinalObjectKeyPrefix("User 1")).toBe(
      "avatars/user-1/final",
    );
    expect(pendingKey).toMatch(
      /^avatars\/user-1\/pending\/avatar-1717171717000-[a-z0-9]+\.webp$/,
    );
    expect(finalKey).toMatch(
      /^avatars\/user-1\/final\/avatar-1717171717000-[a-z0-9]+\.webp$/,
    );
    expect(assertAvatarPendingKeyMatchesUser(pendingKey, "User 1")).toBe(true);
    expect(assertAvatarPendingKeyMatchesUser(pendingKey, "another-user")).toBe(
      false,
    );
    expect(assertAvatarKeyMatchesUser(finalKey, "User 1")).toBe(true);
    expect(assertAvatarKeyMatchesUser(pendingKey, "User 1")).toBe(false);

    expect(getAvatarPendingVersionFromObjectKey(pendingKey, "User 1")).toMatch(
      /^avatar-1717171717000-[a-z0-9]+\.webp$/,
    );
    expect(getAvatarVersionFromObjectKey(finalKey, "User 1")).toMatch(
      /^avatar-1717171717000-[a-z0-9]+\.webp$/,
    );
    expect(
      getAvatarVersionFromObjectKey(
        "avatars/user-1/final/avatar-1717171717000-x.svg",
        "User 1",
      ),
    ).toBeNull();
  });

  it("only resolves a stored URL from this API into an avatar object reference", () => {
    const key = "avatars/user-1/final/avatar-1717171717000-abc123.webp";
    const image = buildAvatarImageUrl(
      "https://api.example.test/api/avatar/finalize",
      "user-1",
      key,
    );
    const allowedOrigins = new Set(["https://api.example.test"]);

    const imageUrl = new URL(image);
    expect(imageUrl.origin).toBe("https://api.example.test");
    expect(imageUrl.pathname).toBe("/api/avatar/user-1");
    expect(imageUrl.searchParams.get("v")).toBe(
      "avatar-1717171717000-abc123.webp",
    );
    const signature = imageUrl.searchParams.get("s");
    expect(signature).toMatch(/^[a-zA-Z0-9_-]+$/);
    if (!signature) throw new Error("Expected a signed avatar URL.");
    const reference = getStoredAvatarReference(image, "user-1", allowedOrigins);
    expect(reference).toEqual({
      key,
      pathname: "/api/avatar/user-1",
      signature,
      version: "avatar-1717171717000-abc123.webp",
    });
    if (!reference) throw new Error("Expected a valid avatar reference.");
    expect(isCurrentAvatarRequest(image, reference)).toBe(true);
    expect(
      getStoredAvatarReference(
        "https://avatars.githubusercontent.com/u/1",
        "user-1",
        allowedOrigins,
      ),
    ).toBeNull();
    expect(
      getStoredAvatarReference(
        "https://api.example.test/api/avatar/user-1?v=avatar-1717171717000-abc123.svg",
        "user-1",
        allowedOrigins,
      ),
    ).toBeNull();
    imageUrl.searchParams.delete("s");
    expect(
      getStoredAvatarReference(imageUrl.toString(), "user-1", allowedOrigins),
    ).toBeNull();
    expect(isCurrentAvatarRequest(imageUrl.toString(), reference)).toBe(false);
    imageUrl.searchParams.set("s", signature);
    imageUrl.searchParams.set("s", "forged");
    expect(
      getStoredAvatarReference(imageUrl.toString(), "user-1", allowedOrigins),
    ).toBeNull();
    expect(isCurrentAvatarRequest(imageUrl.toString(), reference)).toBe(false);
    imageUrl.searchParams.set("s", signature);
    imageUrl.searchParams.set("unexpected", "1");
    expect(
      getStoredAvatarReference(imageUrl.toString(), "user-1", allowedOrigins),
    ).toBeNull();
    expect(
      getStoredAvatarReference(image, "another-user", allowedOrigins),
    ).toBeNull();

    const currentUrlWithUnexpectedQuery = new URL(image);
    currentUrlWithUnexpectedQuery.searchParams.set("unexpected", "1");
    expect(
      isCurrentAvatarRequest(
        currentUrlWithUnexpectedQuery.toString(),
        reference,
      ),
    ).toBe(false);
  });

  it("keeps avatar URL creation and validation aligned behind an API path prefix", () => {
    vi.stubEnv("KANEO_API_URL", "https://api.example.test/kaneo/api");
    const key = "avatars/user-1/final/avatar-1717171717000-abc123.webp";
    const image = buildAvatarImageUrl(
      "https://api.example.test/kaneo/api/avatar/finalize",
      "user-1",
      key,
    );
    const imageUrl = new URL(image);

    expect(imageUrl.pathname).toBe("/kaneo/api/avatar/user-1");
    const reference = getStoredAvatarReference(
      image,
      "user-1",
      new Set(["https://api.example.test"]),
      new Set(["/kaneo/api/avatar/user-1"]),
    );
    expect(reference).toMatchObject({
      key,
      pathname: "/kaneo/api/avatar/user-1",
    });
    if (!reference) throw new Error("Expected a valid avatar reference.");

    // A reverse proxy can strip `/kaneo` before forwarding the route to this
    // service. The signature/version still identify the stored current avatar.
    const proxiedRequest = new URL(image);
    proxiedRequest.pathname = "/api/avatar/user-1";
    expect(isCurrentAvatarRequest(proxiedRequest.toString(), reference)).toBe(
      true,
    );
  });

  it("verifies the uploaded object's type and size from HEAD metadata", () => {
    expect(() =>
      validateAvatarObjectMetadata(
        {
          contentType: "image/webp",
          contentLength: 1024,
          etag: '"etag"',
          lastModified: undefined,
        },
        { contentType: "image/webp", size: 1024 },
      ),
    ).not.toThrow();

    expect(() =>
      validateAvatarObjectMetadata(
        {
          contentType: "image/svg+xml",
          contentLength: 1024,
          etag: '"etag"',
          lastModified: undefined,
        },
        { contentType: "image/svg+xml", size: 1024 },
      ),
    ).toThrow("Uploaded avatar has an unsupported content type.");

    expect(() =>
      validateAvatarObjectMetadata(
        {
          contentType: "image/png",
          contentLength: 1024,
          etag: '"etag"',
          lastModified: undefined,
        },
        { contentType: "image/webp", size: 1024 },
      ),
    ).toThrow("Uploaded avatar content type does not match the request.");

    expect(() =>
      validateAvatarObjectMetadata(
        {
          contentType: "image/png",
          contentLength: 1025,
          etag: '"etag"',
          lastModified: undefined,
        },
        { contentType: "image/png", size: 1024 },
      ),
    ).toThrow("Uploaded avatar size does not match the request.");

    expect(() =>
      validateAvatarObjectMetadata(
        {
          contentType: "image/png",
          contentLength: 1024,
          etag: undefined,
          lastModified: undefined,
        },
        { contentType: "image/png", size: 1024 },
      ),
    ).toThrow("Uploaded avatar ETag could not be verified.");
  });
});
