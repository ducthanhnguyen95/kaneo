import { getApiUrl } from "@/fetchers/get-api-url";

export const MAX_AVATAR_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export const AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export const AVATAR_ACCEPT_ATTRIBUTE = AVATAR_MIME_TYPES.join(",");

type AvatarMimeType = (typeof AVATAR_MIME_TYPES)[number];

export type AvatarFileValidationError =
  | "empty"
  | "too-large"
  | "unsupported-type";

type AvatarUploadResponse = {
  headers: Record<string, string>;
  key: string;
  uploadUrl: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAvatarMimeType(value: string): value is AvatarMimeType {
  return AVATAR_MIME_TYPES.includes(value as AvatarMimeType);
}

export function validateAvatarFile(
  file: File,
): AvatarFileValidationError | null {
  if (file.size <= 0) return "empty";
  if (!isAvatarMimeType(file.type.toLowerCase())) return "unsupported-type";
  if (file.size > MAX_AVATAR_FILE_SIZE_BYTES) return "too-large";
  return null;
}

async function getResponseError(response: Response) {
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const payload: unknown = await response.json().catch(() => null);
    if (isRecord(payload) && typeof payload.message === "string") {
      return payload.message;
    }
  }

  const text = await response.text().catch(() => "");
  return text || `Request failed with status ${response.status}.`;
}

function parseUploadResponse(payload: unknown): AvatarUploadResponse {
  if (
    !isRecord(payload) ||
    typeof payload.key !== "string" ||
    typeof payload.uploadUrl !== "string"
  ) {
    throw new Error("Invalid avatar upload response.");
  }

  const headers = isRecord(payload.headers)
    ? Object.fromEntries(
        Object.entries(payload.headers).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};

  return {
    headers,
    key: payload.key,
    uploadUrl: payload.uploadUrl,
  };
}

function normalizeAvatarUrl(url: string) {
  if (!url.startsWith("/")) return url;
  return new URL(url, getApiUrl("/")).toString();
}

function parseFinalizeResponse(payload: unknown): string {
  if (!isRecord(payload)) {
    throw new Error("Invalid avatar finalize response.");
  }

  const imageUrl = [payload.image, payload.avatarUrl, payload.url].find(
    (value): value is string => typeof value === "string" && value.length > 0,
  );

  if (!imageUrl) {
    throw new Error("Avatar finalize response did not include an image URL.");
  }

  return normalizeAvatarUrl(imageUrl);
}

export async function createAvatarUpload(
  file: File,
): Promise<AvatarUploadResponse> {
  const response = await fetch(getApiUrl("/avatar/upload"), {
    body: JSON.stringify({
      contentType: file.type,
      filename: file.name || "avatar",
      size: file.size,
    }),
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getResponseError(response));
  }

  return parseUploadResponse((await response.json()) as unknown);
}

export async function finalizeAvatarUpload({
  file,
  key,
}: {
  file: File;
  key: string;
}): Promise<string> {
  const response = await fetch(getApiUrl("/avatar/finalize"), {
    body: JSON.stringify({
      contentType: file.type,
      filename: file.name || "avatar",
      key,
      size: file.size,
    }),
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await getResponseError(response));
  }

  return parseFinalizeResponse((await response.json()) as unknown);
}

export async function uploadAvatar(file: File): Promise<string> {
  const upload = await createAvatarUpload(file);
  const headers = new Headers(upload.headers);

  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", file.type);
  }

  const response = await fetch(upload.uploadUrl, {
    body: file,
    headers,
    method: "PUT",
  });

  if (!response.ok) {
    throw new Error("Failed to upload avatar to storage.");
  }

  return finalizeAvatarUpload({ file, key: upload.key });
}

export async function deleteAvatar(image: string) {
  const response = await fetch(getApiUrl("/avatar"), {
    body: JSON.stringify({ image }),
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    method: "DELETE",
  });

  if (!response.ok) {
    throw new Error(await getResponseError(response));
  }
}
