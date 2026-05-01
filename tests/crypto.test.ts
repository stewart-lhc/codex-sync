import { describe, expect, test } from "vitest";
import {
  computeObjectId,
  createKeybox,
  decryptBuffer,
  decryptKeybox,
  encryptBuffer,
} from "../src/crypto.js";

describe("crypto", () => {
  test("decrypts keybox with the sync password and rejects a wrong password", async () => {
    const vaultKey = Buffer.alloc(32, 7);
    const keybox = await createKeybox(vaultKey, "correct horse battery staple");

    await expect(
      decryptKeybox(keybox, "correct horse battery staple"),
    ).resolves.toEqual(vaultKey);
    await expect(decryptKeybox(keybox, "wrong password")).rejects.toThrow(
      /decrypt/i,
    );
  });

  test("AES-GCM encrypted buffers decrypt and fail after tampering", () => {
    const key = Buffer.alloc(32, 3);
    const sealed = encryptBuffer(
      Buffer.from("secret codex session"),
      key,
      "manifest",
    );

    expect(decryptBuffer(sealed, key, "manifest").toString("utf8")).toBe(
      "secret codex session",
    );

    const tampered = {
      ...sealed,
      ciphertext: Buffer.from(sealed.ciphertext),
    };
    tampered.ciphertext[0] ^= 1;

    expect(() => decryptBuffer(tampered, key, "manifest")).toThrow();
  });

  test("object ids are stable for identical content and change for different content", () => {
    const key = Buffer.alloc(32, 9);
    const first = computeObjectId(Buffer.from("same"), key);
    const second = computeObjectId(Buffer.from("same"), key);
    const third = computeObjectId(Buffer.from("different"), key);

    expect(first).toBe(second);
    expect(first).not.toBe(third);
  });
});
