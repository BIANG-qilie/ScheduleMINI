import { describe, expect, it } from "vitest";
import { bytesToBase64, decryptBytes, decryptPayload, encryptBytes, encryptPayload } from "@/lib/sync/crypto";

function referenceBase64(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

describe("同步 Base64", () => {
  it("和逐字节编码是同一段 base64", () => {
    const lengths = [0, 1, 2, 3, 8191, 8192, 8193, 20000];
    for (const length of lengths) {
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) bytes[i] = (i * 17 + 3) & 0xff;
      expect(bytesToBase64(bytes)).toBe(referenceBase64(bytes));
    }
  });

  it("照片字节和日程切片往返后还是原文", async () => {
    const code = "AB12CD";
    const bytes = new Uint8Array(4000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;
    expect(await decryptBytes(code, await encryptBytes(code, bytes))).toEqual(bytes);
    const doc = { title: "数学", n: 1 };
    expect(await decryptPayload(code, await encryptPayload(code, doc))).toEqual(doc);
  });
});