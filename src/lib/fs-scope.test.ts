import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("fs scope", () => {
  it("does not grant the home directory", () => {
    const text = readFileSync(new URL("../../src-tauri/capabilities/default.json", import.meta.url), "utf8");
    expect(text).not.toContain("$HOME");
    expect(text).not.toContain("$HOME/**");
  });
});
