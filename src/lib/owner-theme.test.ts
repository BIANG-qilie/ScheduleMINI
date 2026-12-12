import { describe, expect, it } from "vitest";
import { DEFAULT_SHARED_COLOR } from "@/lib/config";
import {
  SHARED_OWNER_THEME,
  ownerThemeColor,
  ownerThemeStyle,
} from "@/lib/owner-theme";

const couple = { selfColor: "#112233", partnerColor: "#445566" };

describe("owner theme", () => {
  it("follows couple colors for self and partner, and uses rose for shared", () => {
    expect(ownerThemeColor("self", couple)).toBe("#112233");
    expect(ownerThemeColor("partner", couple)).toBe("#445566");
    expect(ownerThemeColor("shared", couple)).toBe(SHARED_OWNER_THEME);
    expect(SHARED_OWNER_THEME).toBe("#e2447a");
    expect(ownerThemeColor("shared", couple)).not.toBe("#f3a6a0");
    expect(ownerThemeColor("shared", couple)).not.toBe(DEFAULT_SHARED_COLOR);
  });

  it("puts the theme color on the sheet, and the shared palette on 共同", () => {
    const partner = ownerThemeStyle("partner", couple) as Record<string, string>;
    expect(partner["--owner-theme"]).toBe("#445566");
    expect(partner["--owner-surface"]).toBeUndefined();

    const shared = ownerThemeStyle("shared", couple) as Record<string, string>;
    expect(shared["--owner-theme"]).toBe("#e2447a");
    expect(shared["--owner-surface"]).toBe("#fff7f9");
    expect(shared["--owner-page"]).toBe("#fcdfe8");
    expect(shared["--color-ink"]).toBe("#40222f");
  });
});
