import { Readable } from "node:stream";
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createId } from "@paralleldrive/cuid2";
import { config } from "dotenv-mono";

config();

type S3PresignerClient = Parameters<typeof getSignedUrl>[0];
type S3PresignerCommand = Parameters<typeof getSignedUrl>[1];

const DEFAULT_MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024;
const DEFAULT_PRESIGN_TTL_SECONDS = 300;

const allowedImageMimeTypes = new Set([
  "image/apng",
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/svg+xml",
  "image/webp",
]);

const allowedAvatarMimeTypes = new Set([
  "image/avif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const avatarExtensionByContentType = new Map([
  ["image/avif", "avif"],
  ["image/jpeg", "jpeg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

const avatarVersionPattern =
  /^avatar-\d{13}-[a-z0-9]+\.(?:avif|jpeg|png|webp)$/;

export function isImageContentType(contentType: string) {
  return allowedImageMimeTypes.has(contentType.toLowerCase());
}

export function isAvatarContentType(contentType: string) {
  return allowedAvatarMimeTypes.has(contentType.trim().toLowerCase());
}

type UploadSurface = "description" | "comment";

type StorageConfig = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
  forcePathStyle: boolean;
  maxImageUploadBytes: number;
  presignTtlSeconds: number;
};

type TaskImageUploadContext = {
  workspaceId: string;
  projectId: string;
  taskId: string;
  surface: UploadSurface;
  filename: string;
  contentType: string;
};

export type AvatarUploadContext = {
  userId: string;
  filename: string;
  contentType: string;
};

type TaskImageUploadUrl = {
  key: string;
  uploadUrl: string;
  headers: Record<string, string>;
};

type AssetObject = {
  body: unknown;
  contentType: string | undefined;
  contentLength: number | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
};

export type StoredObjectMetadata = Omit<AssetObject, "body">;

let clientCache:
  | {
      cacheKey: string;
      client: S3Client;
    }
  | undefined;

function env(name: string) {
  return process.env[name]?.trim() || "";
}

export function parseBoolean(value: string | undefined, fallback: boolean) {
  if (value === undefined || value.trim() === "") return fallback;
  return value.trim().toLowerCase() === "true";
}

export function parsePositiveInt(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value?.trim() || "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function getStorageConfig(): StorageConfig {
  const endpoint = env("S3_ENDPOINT");
  const bucket = env("S3_BUCKET");
  const accessKeyId = env("S3_ACCESS_KEY_ID");
  const secretAccessKey = env("S3_SECRET_ACCESS_KEY");

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "S3 uploads are not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.",
    );
  }

  return {
    endpoint,
    region: env("S3_REGION") || "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl: env("S3_PUBLIC_BASE_URL") || undefined,
    forcePathStyle: parseBoolean(process.env.S3_FORCE_PATH_STYLE, true),
    maxImageUploadBytes: parsePositiveInt(
      process.env.S3_MAX_IMAGE_UPLOAD_BYTES,
      DEFAULT_MAX_IMAGE_UPLOAD_BYTES,
    ),
    presignTtlSeconds: parsePositiveInt(
      process.env.S3_PRESIGN_TTL_SECONDS,
      DEFAULT_PRESIGN_TTL_SECONDS,
    ),
  };
}

function getMaxImageUploadBytes() {
  return parsePositiveInt(
    process.env.S3_MAX_IMAGE_UPLOAD_BYTES,
    DEFAULT_MAX_IMAGE_UPLOAD_BYTES,
  );
}

function getClient(config: StorageConfig) {
  const cacheKey = JSON.stringify({
    endpoint: config.endpoint,
    region: config.region,
    accessKeyId: config.accessKeyId,
    bucket: config.bucket,
    forcePathStyle: config.forcePathStyle,
  });

  if (clientCache?.cacheKey === cacheKey) {
    return clientCache.client;
  }

  const clientConfig: S3ClientConfig = {
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    // Avoid auto-injecting checksum params for presigned PUT URLs. Some
    // S3-compatible providers (e.g. Garage/R2) reject mismatched hoisted CRCs.
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  };

  const client = new S3Client(clientConfig);
  clientCache = { cacheKey, client };
  return client;
}

export function sanitizePathSegment(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "") || "file"
  );
}

export function getFileExtension(filename: string) {
  const normalized = filename.trim();
  const extension = normalized.includes(".")
    ? normalized.split(".").pop() || ""
    : "";

  return sanitizePathSegment(extension).slice(0, 12);
}

export function buildObjectKeyPrefix(
  context: Omit<TaskImageUploadContext, "filename" | "contentType">,
) {
  const surfaceFolder =
    context.surface === "comment" ? "comments" : "descriptions";

  return [
    "workspace",
    sanitizePathSegment(context.workspaceId),
    "project",
    sanitizePathSegment(context.projectId),
    "task",
    sanitizePathSegment(context.taskId),
    surfaceFolder,
  ].join("/");
}

export function buildObjectKey(context: TaskImageUploadContext) {
  const extension = getFileExtension(context.filename);
  const objectKeyPrefix = buildObjectKeyPrefix(context);
  const timestamp = Date.now();
  const randomId = createId();

  const baseName = sanitizePathSegment(
    context.filename.replace(/\.[^/.]+$/, "") || "image",
  ).slice(0, 64);

  const fileName = extension
    ? `${baseName}-${timestamp}-${randomId}.${extension}`
    : `${baseName}-${timestamp}-${randomId}`;

  return `${objectKeyPrefix}/${fileName}`;
}

export function buildAvatarObjectKeyPrefix(userId: string) {
  return ["avatars", sanitizePathSegment(userId)].join("/");
}

export function buildAvatarPendingObjectKeyPrefix(userId: string) {
  return `${buildAvatarObjectKeyPrefix(userId)}/pending`;
}

export function buildAvatarFinalObjectKeyPrefix(userId: string) {
  return `${buildAvatarObjectKeyPrefix(userId)}/final`;
}

function buildAvatarVersion(contentType: string) {
  const normalizedContentType = contentType.trim().toLowerCase();
  const extension = avatarExtensionByContentType.get(normalizedContentType);

  if (!extension) {
    throw new Error("Avatar uploads must be JPEG, PNG, WebP, or AVIF images.");
  }

  const timestamp = Date.now();
  const randomId = createId();
  return `avatar-${timestamp}-${randomId}.${extension}`;
}

export function buildAvatarPendingObjectKey(context: AvatarUploadContext) {
  return `${buildAvatarPendingObjectKeyPrefix(context.userId)}/${buildAvatarVersion(
    context.contentType,
  )}`;
}

export function buildAvatarFinalObjectKey(
  context: Pick<AvatarUploadContext, "userId" | "contentType">,
) {
  return `${buildAvatarFinalObjectKeyPrefix(context.userId)}/${buildAvatarVersion(
    context.contentType,
  )}`;
}

export function getAvatarVersionFromObjectKey(key: string, userId: string) {
  const prefix = `${buildAvatarFinalObjectKeyPrefix(userId)}/`;
  if (!key.startsWith(prefix)) return null;

  const version = key.slice(prefix.length);
  return avatarVersionPattern.test(version) ? version : null;
}

export function getAvatarPendingVersionFromObjectKey(
  key: string,
  userId: string,
) {
  const prefix = `${buildAvatarPendingObjectKeyPrefix(userId)}/`;
  if (!key.startsWith(prefix)) return null;

  const version = key.slice(prefix.length);
  return avatarVersionPattern.test(version) ? version : null;
}

export function validateTaskAssetUploadInput(
  contentType: string,
  size: number,
) {
  const maxImageUploadBytes = getMaxImageUploadBytes();

  if (!contentType.trim()) {
    throw new Error("A valid content type is required.");
  }

  if (size <= 0) {
    throw new Error("Upload size must be greater than zero.");
  }

  if (size > maxImageUploadBytes) {
    throw new Error(
      `Upload exceeds the maximum upload size of ${Math.floor(maxImageUploadBytes / (1024 * 1024))}MB.`,
    );
  }
}

export function validateAvatarUploadInput(contentType: string, size: number) {
  if (!isAvatarContentType(contentType)) {
    throw new Error("Avatar uploads must be JPEG, PNG, WebP, or AVIF images.");
  }

  if (!Number.isFinite(size) || size <= 0) {
    throw new Error("Avatar upload size must be greater than zero.");
  }

  if (size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error("Avatar upload exceeds the maximum upload size of 2MB.");
  }
}

let bucketCreated = false;

async function ensureBucketExists(client: S3Client, bucketName: string) {
  if (bucketCreated) return;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucketName }));
    bucketCreated = true;
  } catch (error: unknown) {
    const err = error as {
      $metadata?: { httpStatusCode?: number };
      message?: string;
      name?: string;
    };
    const isNotFound =
      err.name === "NotFound" ||
      err.$metadata?.httpStatusCode === 404 ||
      err.name === "NoSuchBucket";

    if (isNotFound) {
      try {
        await client.send(new CreateBucketCommand({ Bucket: bucketName }));
        bucketCreated = true;
        console.log(`[Storage] Bucket "${bucketName}" created successfully.`);
      } catch (createErr) {
        console.warn(
          `[Storage] Failed to auto-create bucket "${bucketName}":`,
          createErr,
        );
      }
    } else if (err.$metadata?.httpStatusCode === 403) {
      // AccessDenied - bucket likely exists but credentials are restricted (typical in prod).
      bucketCreated = true;
    } else {
      console.warn(
        `[Storage] Error checking bucket "${bucketName}":`,
        err.message || err,
      );
    }
  }
}

async function getPresignedPutObjectUrl(
  client: S3Client,
  command: PutObjectCommand,
  expiresIn: number,
) {
  // The lockfile currently resolves different minor versions of Smithy's
  // type package for the S3 client and presigner. Their runtime interfaces
  // are compatible; keep that vendor type bridge in one place.
  return getSignedUrl(
    client as unknown as S3PresignerClient,
    command as unknown as S3PresignerCommand,
    { expiresIn },
  );
}

export async function createTaskImageUploadUrl(
  context: TaskImageUploadContext,
): Promise<TaskImageUploadUrl> {
  const config = getStorageConfig();
  const client = getClient(config);

  await ensureBucketExists(client, config.bucket);

  const key = buildObjectKey(context);

  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: context.contentType,
  });

  const uploadUrl = await getPresignedPutObjectUrl(
    client,
    command,
    config.presignTtlSeconds,
  );

  return {
    key,
    uploadUrl,
    headers: {
      "Content-Type": context.contentType,
    },
  };
}

export async function createAvatarUploadUrl(
  context: AvatarUploadContext,
): Promise<TaskImageUploadUrl> {
  if (!isAvatarContentType(context.contentType)) {
    throw new Error("Avatar uploads must be JPEG, PNG, WebP, or AVIF images.");
  }

  const config = getStorageConfig();
  const client = getClient(config);

  await ensureBucketExists(client, config.bucket);

  const key = buildAvatarPendingObjectKey(context);
  const contentType = context.contentType.trim().toLowerCase();
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: contentType,
  });

  const uploadUrl = await getPresignedPutObjectUrl(
    client,
    command,
    config.presignTtlSeconds,
  );

  return {
    key,
    uploadUrl,
    headers: {
      "Content-Type": contentType,
    },
  };
}

export function assertStorageConfigured() {
  return getStorageConfig();
}

export function assertTaskImageKeyMatchesContext(
  key: string,
  context: Omit<TaskImageUploadContext, "filename" | "contentType">,
) {
  const prefix = `${buildObjectKeyPrefix(context)}/`;
  return key.startsWith(prefix);
}

export function assertAvatarKeyMatchesUser(key: string, userId: string) {
  return getAvatarVersionFromObjectKey(key, userId) !== null;
}

export function assertAvatarPendingKeyMatchesUser(key: string, userId: string) {
  return getAvatarPendingVersionFromObjectKey(key, userId) !== null;
}

export async function getPrivateObjectMetadata(
  key: string,
): Promise<StoredObjectMetadata> {
  const config = getStorageConfig();
  const client = getClient(config);
  const response = await client.send(
    new HeadObjectCommand({
      Bucket: config.bucket,
      Key: key,
    }),
  );

  return {
    contentType: response.ContentType,
    contentLength: response.ContentLength,
    etag: response.ETag,
    lastModified: response.LastModified,
  };
}

export async function deletePrivateObject(key: string) {
  const config = getStorageConfig();
  const client = getClient(config);
  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucket,
      Key: key,
    }),
  );
}

export async function copyPrivateObject({
  sourceKey,
  destinationKey,
  contentType,
  sourceEtag,
}: {
  sourceKey: string;
  destinationKey: string;
  contentType: string;
  sourceEtag: string;
}) {
  const config = getStorageConfig();
  const client = getClient(config);
  const encodedSourceKey = sourceKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  await client.send(
    new CopyObjectCommand({
      Bucket: config.bucket,
      Key: destinationKey,
      CopySource: `${encodeURIComponent(config.bucket)}/${encodedSourceKey}`,
      CopySourceIfMatch: sourceEtag,
      ContentType: contentType,
      MetadataDirective: "REPLACE",
    }),
  );
}

export async function getPrivateObject(key: string): Promise<AssetObject> {
  const config = getStorageConfig();
  const client = getClient(config);
  const response = await client.send(
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
    }),
  );

  if (!response.Body) {
    throw new Error("Storage object body is missing.");
  }

  const body =
    "transformToWebStream" in response.Body
      ? response.Body.transformToWebStream()
      : Readable.toWeb(response.Body as Readable);

  return {
    body,
    contentType: response.ContentType,
    contentLength: response.ContentLength,
    etag: response.ETag,
    lastModified: response.LastModified,
  };
}
