import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  copyPrivateObject: vi.fn(),
  dbSelect: vi.fn(),
  deletePrivateObject: vi.fn(),
  getPrivateObject: vi.fn(),
  getPrivateObjectMetadata: vi.fn(),
}));

vi.mock("../../../apps/api/src/database", () => ({
  default: {
    select: mocks.dbSelect,
  },
}));

vi.mock("../../../apps/api/src/storage/s3", async (importOriginal) => {
  const actual = await importOriginal();

  return {
    ...actual,
    copyPrivateObject: mocks.copyPrivateObject,
    deletePrivateObject: mocks.deletePrivateObject,
    getPrivateObject: mocks.getPrivateObject,
    getPrivateObjectMetadata: mocks.getPrivateObjectMetadata,
  };
});

import avatar, {
  buildAvatarImageUrl,
  publicAvatar,
} from "../../../apps/api/src/avatar";

const API_ORIGIN = "https://api.example.test";
const USER_ID = "user-1";
const CURRENT_KEY = "avatars/user-1/final/avatar-1717171717000-current123.webp";
const PREVIOUS_KEY =
  "avatars/user-1/final/avatar-1717171717001-previous123.webp";
const PENDING_KEY =
  "avatars/user-1/pending/avatar-1717171717002-pending123.webp";

type TestVariables = {
  Variables: {
    userId: string;
  };
};

function setStoredImage(image: string | null) {
  const limit = vi.fn().mockResolvedValue([{ image }]);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mocks.dbSelect.mockReturnValue({ from });
}

function makeAvatarImage(key: string) {
  return buildAvatarImageUrl(`${API_ORIGIN}/api/avatar/finalize`, USER_ID, key);
}

function createPublicApp() {
  const app = new Hono();
  app.route("/api", publicAvatar);
  return app;
}

function createPrivateApp() {
  const app = new Hono<TestVariables>();
  app.use("*", async (c, next) => {
    c.set("userId", USER_ID);
    await next();
  });
  app.route("/api/avatar", avatar);
  return app;
}

function jsonRequestInit(body: unknown) {
  return {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  };
}

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "avatar-test-signing-secret-with-32-characters");
  vi.stubEnv("KANEO_API_URL", API_ORIGIN);

  mocks.copyPrivateObject.mockReset();
  mocks.dbSelect.mockReset();
  mocks.deletePrivateObject.mockReset();
  mocks.getPrivateObject.mockReset();
  mocks.getPrivateObjectMetadata.mockReset();

  mocks.copyPrivateObject.mockResolvedValue(undefined);
  mocks.deletePrivateObject.mockResolvedValue(undefined);
  mocks.getPrivateObject.mockResolvedValue({
    body: new Uint8Array([1, 2, 3]),
    contentLength: 3,
    contentType: "image/webp",
    etag: '"avatar-etag"',
    lastModified: undefined,
  });
  mocks.getPrivateObjectMetadata.mockResolvedValue({
    contentLength: 3,
    contentType: "image/webp",
    etag: '"pending-etag"',
    lastModified: undefined,
  });
  setStoredImage(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("public avatar route", () => {
  it("streams only the current signed avatar without requiring authentication", async () => {
    const image = makeAvatarImage(CURRENT_KEY);
    setStoredImage(image);

    const response = await createPublicApp().request(image);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([
      1, 2, 3,
    ]);
    expect(mocks.getPrivateObject).toHaveBeenCalledWith(CURRENT_KEY);
  });

  it("rejects stale, forged, and cache-key-extended avatar URLs", async () => {
    const image = makeAvatarImage(CURRENT_KEY);
    const staleImage = makeAvatarImage(PREVIOUS_KEY);
    setStoredImage(image);

    const forgedUrl = new URL(image);
    forgedUrl.searchParams.set("s", "forged");

    const extendedUrl = new URL(image);
    extendedUrl.searchParams.set("unexpected", "1");

    const app = createPublicApp();
    for (const requestUrl of [
      staleImage,
      forgedUrl.toString(),
      extendedUrl.toString(),
    ]) {
      const response = await app.request(requestUrl);
      expect(response.status).toBe(404);
    }

    expect(mocks.getPrivateObject).not.toHaveBeenCalled();
  });
});

describe("private avatar cleanup route", () => {
  it("does not delete an active reference, including an equivalent reordered URL", async () => {
    const currentImage = makeAvatarImage(CURRENT_KEY);
    setStoredImage(currentImage);

    const reorderedCurrentUrl = new URL(currentImage);
    const version = reorderedCurrentUrl.searchParams.get("v");
    const signature = reorderedCurrentUrl.searchParams.get("s");
    if (!version || !signature) throw new Error("Expected signed avatar URL.");
    reorderedCurrentUrl.search = "";
    reorderedCurrentUrl.searchParams.set("s", signature);
    reorderedCurrentUrl.searchParams.set("v", version);

    const response = await createPrivateApp().request(
      `${API_ORIGIN}/api/avatar`,
      {
        ...jsonRequestInit({ image: reorderedCurrentUrl.toString() }),
        method: "DELETE",
      },
    );

    expect(response.status).toBe(200);
    expect(mocks.deletePrivateObject).not.toHaveBeenCalled();
  });

  it("deletes a valid signed reference after it is no longer current", async () => {
    const currentImage = makeAvatarImage(CURRENT_KEY);
    const previousImage = makeAvatarImage(PREVIOUS_KEY);
    setStoredImage(currentImage);

    const response = await createPrivateApp().request(
      `${API_ORIGIN}/api/avatar`,
      {
        ...jsonRequestInit({ image: previousImage }),
        method: "DELETE",
      },
    );

    expect(response.status).toBe(200);
    expect(mocks.deletePrivateObject).toHaveBeenCalledWith(PREVIOUS_KEY);
  });
});

describe("avatar finalization route", () => {
  it("returns a signed image after copying and tolerates pending cleanup failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.deletePrivateObject.mockRejectedValue(
      new Error("Pending cleanup unavailable"),
    );

    const response = await createPrivateApp().request(
      `${API_ORIGIN}/api/avatar/finalize`,
      {
        ...jsonRequestInit({
          contentType: "image/webp",
          filename: "avatar.webp",
          key: PENDING_KEY,
          size: 3,
        }),
        method: "POST",
      },
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { image: string };
    const imageUrl = new URL(payload.image);
    expect(imageUrl.origin).toBe(API_ORIGIN);
    expect(imageUrl.pathname).toBe(`/api/avatar/${USER_ID}`);
    expect(imageUrl.searchParams.get("v")).toMatch(
      /^avatar-\d{13}-[a-z0-9]+\.webp$/,
    );
    expect(imageUrl.searchParams.get("s")).toMatch(/^[a-zA-Z0-9_-]+$/);
    const copyInput = mocks.copyPrivateObject.mock.calls[0]?.[0] as {
      destinationKey: string;
    };
    expect(mocks.copyPrivateObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: "image/webp",
        destinationKey: expect.stringMatching(
          /^avatars\/user-1\/final\/avatar-\d{13}-[a-z0-9]+\.webp$/,
        ),
        sourceEtag: '"pending-etag"',
        sourceKey: PENDING_KEY,
      }),
    );
    expect(imageUrl.searchParams.get("v")).toBe(
      copyInput.destinationKey.split("/").at(-1),
    );
    expect(mocks.deletePrivateObject).toHaveBeenCalledWith(PENDING_KEY);
    expect(warn).toHaveBeenCalledWith(
      "Failed to delete finalized pending avatar:",
      expect.any(Error),
    );
  });

  it("maps a conditional copy conflict to 409 without deleting the pending object", async () => {
    const preconditionError = Object.assign(new Error("Object changed"), {
      $metadata: { httpStatusCode: 412 },
    });
    mocks.copyPrivateObject.mockRejectedValue(preconditionError);

    const response = await createPrivateApp().request(
      `${API_ORIGIN}/api/avatar/finalize`,
      {
        ...jsonRequestInit({
          contentType: "image/webp",
          filename: "avatar.webp",
          key: PENDING_KEY,
          size: 3,
        }),
        method: "POST",
      },
    );

    expect(response.status).toBe(409);
    expect(mocks.copyPrivateObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: "image/webp",
        sourceEtag: '"pending-etag"',
        sourceKey: PENDING_KEY,
      }),
    );
    expect(mocks.deletePrivateObject).not.toHaveBeenCalled();
  });
});
