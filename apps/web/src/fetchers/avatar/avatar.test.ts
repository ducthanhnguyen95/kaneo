import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AVATAR_MIME_TYPES,
  deleteAvatar,
  MAX_AVATAR_FILE_SIZE_BYTES,
  validateAvatarFile,
} from "./avatar";

function createAvatarFile(type: string, size = 1) {
  return new File([new Uint8Array(size)], "avatar", { type });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateAvatarFile", () => {
  it("accepts each supported avatar image type at the size limit", () => {
    for (const type of AVATAR_MIME_TYPES) {
      expect(
        validateAvatarFile(createAvatarFile(type, MAX_AVATAR_FILE_SIZE_BYTES)),
      ).toBeNull();
    }
  });

  it("rejects empty, oversized, and unsupported files", () => {
    expect(validateAvatarFile(createAvatarFile("image/png", 0))).toBe("empty");
    expect(
      validateAvatarFile(
        createAvatarFile("image/png", MAX_AVATAR_FILE_SIZE_BYTES + 1),
      ),
    ).toBe("too-large");
    expect(validateAvatarFile(createAvatarFile("image/gif"))).toBe(
      "unsupported-type",
    );
  });
});

describe("deleteAvatar", () => {
  it("sends the previous image for server-side ownership validation", async () => {
    const image =
      "https://api.example.test/api/avatar/user-1?v=avatar-1&s=signed";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await deleteAvatar(image);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/avatar$/),
      {
        body: JSON.stringify({ image }),
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      },
    );
  });
});
