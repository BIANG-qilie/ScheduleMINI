import path from "node:path";
import os from "node:os";

export const APP_IDENTIFIER = "com.desktop.schedule";

/**
 * 与 Tauri `BaseDirectory.AppConfig` 同一目录：
 * Windows `%APPDATA%\com.desktop.schedule`，
 * macOS `~/Library/Application Support/com.desktop.schedule`，
 * Linux `$XDG_CONFIG_HOME/com.desktop.schedule` 或 `~/.config/com.desktop.schedule`。
 */
export function resolveAppConfigDir(options?: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
}): string {
  const platform = options?.platform ?? process.platform;
  const env = options?.env ?? process.env;
  const home = options?.homedir ?? os.homedir();
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  if (platform === "win32") {
    const appData = env.APPDATA;
    if (!appData) {
      throw new Error("找不到 APPDATA，没法定位日程配置");
    }
    return join(appData, APP_IDENTIFIER);
  }
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", APP_IDENTIFIER);
  }
  const base = env.XDG_CONFIG_HOME || join(home, ".config");
  return join(base, APP_IDENTIFIER);
}
