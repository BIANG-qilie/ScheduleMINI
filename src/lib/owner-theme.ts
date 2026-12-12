import type { CSSProperties } from "react";
import type { ItemOwner } from "@/lib/config";

/**
 * 编辑页和补录里「共同」的主题色。
 * 日程卡片仍用 DEFAULT_SHARED_COLOR，顶栏圆点仍是原来的浅粉。
 */
export const SHARED_OWNER_THEME = "#e2447a";

export function ownerThemeColor(
  owner: ItemOwner,
  couple: { selfColor: string; partnerColor: string },
): string {
  if (owner === "shared") return SHARED_OWNER_THEME;
  if (owner === "partner") return couple.partnerColor;
  return couple.selfColor;
}

const SHARED_THEME_VARS: Record<string, string> = {
  "--owner-surface": "#fff7f9",
  "--owner-page": "#fcdfe8",
  "--owner-muted": "#9c6879",
  "--owner-line": "#f4d2dc",
  "--owner-foot": "#fff0f4",
  "--owner-enable": "#fff1f5",
  "--owner-card": "#fffafb",
  "--owner-icon": "#dc6a8d",
  "--owner-tile-border": "#f5d6df",
  "--owner-tile-ink": "#8a5566",
  "--owner-seg-bg": "#fdeaf0",
  "--owner-soft-ring": "#f6b4c7",
  "--owner-tile-on": "linear-gradient(160deg,#ff8fb1,#f0588a)",
  "--color-ink": "#40222f",
};

/** 写在带 `.owner-theme` 的对话框上，选中项、开关和底色跟着变。 */
export function ownerThemeStyle(
  owner: ItemOwner,
  couple: { selfColor: string; partnerColor: string },
): CSSProperties {
  const style: Record<string, string> = {
    "--owner-theme": ownerThemeColor(owner, couple),
  };
  if (owner === "shared") Object.assign(style, SHARED_THEME_VARS);
  return style;
}
