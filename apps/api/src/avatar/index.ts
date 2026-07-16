import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import { userTable } from "../database/schema";
import {
  assertAvatarPendingKeyMatchesUser,
  buildAvatarFinalObjectKey,
  buildAvatarFinalObjectKeyPrefix,
  copyPrivateObject,
  createAvatarUploadUrl,
  deletePrivateObject,
  getAvatarVersionFromObjectKey,
  getPrivateObject,
  getPrivateObjectMetadata,
  isAvatarContentType,
  type StoredObjectMetadata,
  validateAvatarUploadInput,
} from "../storage/s3";

type AvatarApiVariables = {
  Variables: {
    userId: string;
  };
};

type AvatarObjectReference = {
  key: string;
  pathname: string;
  signature: string;
  version: string;
};

const httpErrorSchema = v.object({ message: v.string() });
const avatarImageSchema = v.object({ image: v.nullable(v.string()) });
const avatarUploadSchema = v.object({
  filename: v.string(),
  contentType: v.string(),
  size: v.number(),
});
const avatarDeleteSchema = v.object({
  image: v.optional(v.nullable(v.string())),
});

function getAllowedAvatarOrigins(requestUrl: string) {
  const origins = new Set<string>();

  for (const value of [
    requestUrl,
    process.env.KANEO_API_URL,
    process.env.KANEO_CLIENT_URL,
  ]) {
    if (!value) continue;

    try {
      origins.add(new URL(value).origin);
    } catch {
      // Ignore malformed optional deployment URLs. The current request URL is
      // still present for normal API requests.
    }
  }

  return origins;
}

function getAvatarUrlSigningSecret() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("Avatar URLs require AUTH_SECRET to be configured.");
  }

  return secret;
}

function createAvatarUrlSignature(userId: string, version: string) {
  const secret = getAvatarUrlSigningSecret();

  return createHmac("sha256", secret)
    .update(`${userId}\u0000${version}`)
    .digest("base64url");
}

function hasValidAvatarUrlSignature(
  userId: string,
  version: string,
  signature: string,
) {
  let expected: string;
  try {
    expected = createAvatarUrlSignature(userId, version);
  } catch {
    return false;
  }

  const signatureBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (signatureBytes.length !== expectedBytes.length) return false;

  try {
    return timingSafeEqual(signatureBytes, expectedBytes);
  } catch {
    return false;
  }
}

function getCanonicalAvatarApiBaseUrl(requestUrl: string) {
  const configuredApiUrl = process.env.KANEO_API_URL?.trim();

  if (configuredApiUrl) {
    try {
      const url = new URL(configuredApiUrl);
      const normalizedPath = url.pathname.replace(/\/+$/, "");

      url.pathname = normalizedPath.endsWith("/api")
        ? normalizedPath.slice(0, -4) || "/"
        : normalizedPath || "/";
      url.search = "";
      url.hash = "";
      return url;
    } catch {
      // Fall through to the current request origin when deployment config is
      // invalid, matching the rest of the API's URL fallback behavior.
    }
  }

  return new URL(new URL(requestUrl).origin);
}

function getAvatarRoutePath(baseUrl: URL, userId: string) {
  const basePath =
    baseUrl.pathname === "/" ? "" : baseUrl.pathname.replace(/\/$/, "");
  return `${basePath}/api/avatar/${encodeURIComponent(userId)}`;
}

function getAllowedAvatarPaths(requestUrl: string, userId: string) {
  const request = new URL(requestUrl);
  const paths = new Set<string>([
    getAvatarRoutePath(getCanonicalAvatarApiBaseUrl(requestUrl), userId),
    getAvatarRoutePath(new URL(request.origin), userId),
  ]);

  const suffix = `/api/avatar/${encodeURIComponent(userId)}`;
  if (request.pathname.endsWith(suffix)) {
    paths.add(request.pathname);
  }

  return paths;
}

/**
 * Build the immutable, cache-busted public proxy URL stored in `user.image`.
 * The object itself remains private in S3; only this API route reads it.
 */
export function buildAvatarImageUrl(
  requestUrl: string,
  userId: string,
  objectKey: string,
) {
  const version = getAvatarVersionFromObjectKey(objectKey, userId);
  if (!version) {
    throw new Error("Avatar object key does not match the current user.");
  }

  const url = getCanonicalAvatarApiBaseUrl(requestUrl);
  url.pathname = getAvatarRoutePath(url, userId);
  url.searchParams.set("v", version);
  url.searchParams.set("s", createAvatarUrlSignature(userId, version));
  return url.toString();
}

/**
 * Returns a storage object reference only for avatar URLs created by this API.
 * External OAuth/provider image URLs must never become delete/read targets.
 */
export function getStoredAvatarReference(
  image: string | null | undefined,
  userId: string,
  allowedOrigins: ReadonlySet<string>,
  allowedPaths = new Set([`/api/avatar/${encodeURIComponent(userId)}`]),
): AvatarObjectReference | null {
  if (!image) return null;

  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return null;
  }

  if (!allowedOrigins.has(url.origin)) return null;

  if (!allowedPaths.has(url.pathname)) return null;

  for (const name of url.searchParams.keys()) {
    if (name !== "v" && name !== "s") return null;
  }

  const versions = url.searchParams.getAll("v");
  if (versions.length !== 1 || !versions[0]) return null;

  const signatures = url.searchParams.getAll("s");
  if (signatures.length !== 1 || !signatures[0]) return null;

  const version = versions[0];
  const key = `${buildAvatarFinalObjectKeyPrefix(userId)}/${version}`;

  return getAvatarVersionFromObjectKey(key, userId) === version &&
    hasValidAvatarUrlSignature(userId, version, signatures[0])
    ? { key, pathname: url.pathname, signature: signatures[0], version }
    : null;
}

export function isCurrentAvatarRequest(
  requestUrl: string,
  reference: AvatarObjectReference,
) {
  try {
    const url = new URL(requestUrl);

    for (const name of url.searchParams.keys()) {
      if (name !== "v" && name !== "s") return false;
    }

    const versions = url.searchParams.getAll("v");
    const signatures = url.searchParams.getAll("s");

    return (
      versions.length === 1 &&
      signatures.length === 1 &&
      versions[0] === reference.version &&
      signatures[0] === reference.signature
    );
  } catch {
    return false;
  }
}

export function validateAvatarObjectMetadata(
  metadata: StoredObjectMetadata,
  expected: { contentType: string; size: number },
) {
  const contentType = metadata.contentType?.trim().toLowerCase() || "";
  const expectedContentType = expected.contentType.trim().toLowerCase();
  const size = metadata.contentLength;

  if (!isAvatarContentType(contentType)) {
    throw new Error("Uploaded avatar has an unsupported content type.");
  }

  if (contentType !== expectedContentType) {
    throw new Error("Uploaded avatar content type does not match the request.");
  }

  if (typeof size !== "number" || !Number.isFinite(size)) {
    throw new Error("Uploaded avatar size could not be verified.");
  }

  if (!metadata.etag) {
    throw new Error("Uploaded avatar ETag could not be verified.");
  }

  validateAvatarUploadInput(contentType, size);

  if (size !== expected.size) {
    throw new Error("Uploaded avatar size does not match the request.");
  }
}

function toBadRequest(error: unknown, fallback: string) {
  return new HTTPException(400, {
    message: error instanceof Error ? error.message : fallback,
  });
}

function storageStatus(error: unknown) {
  const status = (error as { $metadata?: { httpStatusCode?: number } })
    ?.$metadata?.httpStatusCode;
  if (status === 404) return 404;
  if (status === 412) return 409;
  return 503;
}

export const publicAvatar = new Hono().get(
  "/avatar/:userId",
  describeRoute({
    operationId: "getAvatar",
    tags: ["Avatar"],
    description: "Get a user's current uploaded avatar through the API proxy",
    security: [],
    responses: {
      200: {
        description: "Avatar image stream",
        content: { "image/*": { schema: resolver(v.any()) } },
      },
      404: {
        description: "Avatar not found",
        content: {
          "application/json": { schema: resolver(httpErrorSchema) },
        },
      },
    },
  }),
  validator("param", v.object({ userId: v.string() })),
  async (c) => {
    const { userId } = c.req.valid("param");
    const allowedOrigins = getAllowedAvatarOrigins(c.req.url);
    const allowedPaths = getAllowedAvatarPaths(c.req.url, userId);
    const [user] = await db
      .select({ image: userTable.image })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1);

    const reference = getStoredAvatarReference(
      user?.image,
      userId,
      allowedOrigins,
      allowedPaths,
    );
    // Do not serve an object once the user moved away from this app's avatar
    // URL (for example, to a provider/OAuth image), nor for stale/tampered
    // cache-busted URLs.
    if (!reference || !isCurrentAvatarRequest(c.req.url, reference)) {
      throw new HTTPException(404, { message: "Avatar not found" });
    }

    try {
      const object = await getPrivateObject(reference.key);
      if (!isAvatarContentType(object.contentType || "")) {
        throw new HTTPException(404, { message: "Avatar object not found" });
      }

      const headers = new Headers({
        "Cache-Control": "public, max-age=300",
        "Content-Type": object.contentType || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      });

      if (object.contentLength !== undefined) {
        headers.set("Content-Length", object.contentLength.toString());
      }
      if (object.etag) headers.set("ETag", object.etag);
      if (object.lastModified) {
        headers.set("Last-Modified", object.lastModified.toUTCString());
      }

      return new Response(object.body as BodyInit, { headers });
    } catch (error) {
      console.error("Failed to stream avatar:", error);
      throw new HTTPException(404, { message: "Avatar object not found" });
    }
  },
);

const avatar = new Hono<AvatarApiVariables>()
  .post(
    "/upload",
    describeRoute({
      operationId: "createAvatarUpload",
      tags: ["Avatar"],
      description:
        "Create a presigned upload URL for the current user's avatar",
      responses: {
        200: {
          description: "Avatar upload URL created successfully",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
        400: {
          description: "Invalid avatar upload request",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
        503: {
          description: "Avatar storage is unavailable",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
      },
    }),
    validator("json", avatarUploadSchema),
    async (c) => {
      const { filename, contentType, size } = c.req.valid("json");
      const userId = c.get("userId");

      try {
        validateAvatarUploadInput(contentType, size);
      } catch (error) {
        throw toBadRequest(error, "Invalid avatar upload request");
      }

      try {
        getAvatarUrlSigningSecret();
      } catch (error) {
        throw new HTTPException(503, {
          message:
            error instanceof Error
              ? error.message
              : "Avatar URLs are unavailable",
        });
      }

      try {
        return c.json(
          await createAvatarUploadUrl({ userId, filename, contentType }),
        );
      } catch (error) {
        throw new HTTPException(503, {
          message:
            error instanceof Error
              ? error.message
              : "Avatar uploads are not configured",
        });
      }
    },
  )
  .post(
    "/finalize",
    describeRoute({
      operationId: "finalizeAvatarUpload",
      tags: ["Avatar"],
      description:
        "Verify an uploaded avatar and return its cache-busted API image URL",
      responses: {
        200: {
          description: "Avatar upload finalized successfully",
          content: {
            "application/json": { schema: resolver(avatarImageSchema) },
          },
        },
        400: {
          description: "Invalid avatar upload request",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
        404: {
          description: "Uploaded avatar object not found",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
        409: {
          description: "Uploaded avatar changed before finalization",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
        503: {
          description: "Avatar storage is unavailable",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({
        key: v.string(),
        filename: v.string(),
        contentType: v.string(),
        size: v.number(),
      }),
    ),
    async (c) => {
      const { key, contentType, size } = c.req.valid("json");
      const userId = c.get("userId");
      const normalizedKey = key.trim();

      try {
        validateAvatarUploadInput(contentType, size);
      } catch (error) {
        throw toBadRequest(error, "Invalid avatar upload request");
      }

      if (!assertAvatarPendingKeyMatchesUser(normalizedKey, userId)) {
        throw new HTTPException(400, {
          message: "Avatar upload key does not match the current user.",
        });
      }

      let metadata: StoredObjectMetadata;
      try {
        metadata = await getPrivateObjectMetadata(normalizedKey);
        validateAvatarObjectMetadata(metadata, { contentType, size });
      } catch (error) {
        const status = storageStatus(error);
        if (status === 404) {
          throw new HTTPException(404, {
            message: "Uploaded avatar object not found.",
          });
        }

        if (
          error instanceof Error &&
          error.message.startsWith("Uploaded avatar")
        ) {
          throw toBadRequest(error, "Invalid uploaded avatar");
        }

        if (
          error instanceof Error &&
          error.message.startsWith("Avatar upload")
        ) {
          throw toBadRequest(error, "Invalid uploaded avatar");
        }

        console.error("Failed to verify uploaded avatar:", error);
        throw new HTTPException(503, {
          message: "Avatar storage is unavailable",
        });
      }

      const finalContentType = metadata.contentType?.trim().toLowerCase();
      const sourceEtag = metadata.etag;
      if (!finalContentType || !sourceEtag) {
        throw new HTTPException(503, {
          message: "Uploaded avatar could not be verified.",
        });
      }

      const finalKey = buildAvatarFinalObjectKey({
        userId,
        contentType: finalContentType,
      });
      let image: string;
      try {
        // Build the signed public URL before copying. A signing/configuration
        // failure must not leave a newly-created final object behind.
        image = buildAvatarImageUrl(c.req.url, userId, finalKey);
      } catch (error) {
        throw new HTTPException(503, {
          message:
            error instanceof Error
              ? error.message
              : "Avatar URLs are unavailable",
        });
      }

      try {
        await copyPrivateObject({
          sourceKey: normalizedKey,
          destinationKey: finalKey,
          contentType: finalContentType,
          sourceEtag,
        });
      } catch (error) {
        const status = storageStatus(error);
        if (status === 409) {
          throw new HTTPException(409, {
            message:
              "Avatar upload changed before it could be finalized. Please upload it again.",
          });
        }

        console.error("Failed to finalize uploaded avatar:", error);
        throw new HTTPException(503, {
          message: "Avatar storage is unavailable",
        });
      }

      try {
        await deletePrivateObject(normalizedKey);
      } catch (error) {
        // The final object is already immutable and safe to return. Pending
        // cleanup is best-effort; a bucket lifecycle rule can clean leftovers.
        console.warn("Failed to delete finalized pending avatar:", error);
      }

      return c.json({ image });
    },
  )
  .delete(
    "/",
    describeRoute({
      operationId: "deleteAvatar",
      tags: ["Avatar"],
      description: "Delete the current user's uploaded avatar object",
      responses: {
        200: {
          description: "Avatar object deleted successfully",
          content: {
            "application/json": { schema: resolver(avatarImageSchema) },
          },
        },
        503: {
          description: "Avatar storage is unavailable",
          content: {
            "application/json": { schema: resolver(httpErrorSchema) },
          },
        },
      },
    }),
    validator("json", avatarDeleteSchema),
    async (c) => {
      const userId = c.get("userId");
      const { image: previousImage } = c.req.valid("json");
      const allowedOrigins = getAllowedAvatarOrigins(c.req.url);
      const allowedPaths = getAllowedAvatarPaths(c.req.url, userId);
      const [user] = await db
        .select({ image: userTable.image })
        .from(userTable)
        .where(eq(userTable.id, userId))
        .limit(1);

      const image = previousImage ?? user?.image;
      const reference = getStoredAvatarReference(
        image,
        userId,
        allowedOrigins,
        allowedPaths,
      );
      const currentReference = getStoredAvatarReference(
        user?.image,
        userId,
        allowedOrigins,
        allowedPaths,
      );

      // An external provider/OAuth URL is intentionally not a storage target.
      // Do not delete a still-active image: the frontend first updates Better
      // Auth, then sends the prior signed URL for best-effort cleanup.
      if (
        !reference ||
        (currentReference &&
          currentReference.key === reference.key &&
          currentReference.signature === reference.signature &&
          currentReference.version === reference.version)
      ) {
        return c.json({ image: null });
      }

      try {
        await deletePrivateObject(reference.key);
      } catch (error) {
        console.error("Failed to delete avatar:", error);
        throw new HTTPException(503, {
          message: "Avatar storage is unavailable",
        });
      }

      return c.json({ image: null });
    },
  );

export default avatar;
