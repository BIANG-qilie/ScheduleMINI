import { copyFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliDir = path.join(root, "src-tauri", "resources", "cli");
mkdirSync(cliDir, { recursive: true });

const platform = process.env.TAURI_ENV_PLATFORM || process.platform;
if (platform === "android" || platform === "ios") {
  process.stdout.write("schedulemini: 手机包不带命令行\n");
  process.exit(0);
}

const ext = platform === "windows" || platform === "win32" ? ".exe" : "";
const dest = path.join(cliDir, `schedulemini${ext}`);
execFileSync(process.execPath, [path.join(root, "scripts", "build-schedulemini.mjs"), "--sea", "--out", dest], {
  cwd: root,
  stdio: "inherit",
});
const size = statSync(dest).size;
if (size < 1_000_000) {
  process.stderr.write("schedulemini 二进制不完整\n");
  process.exit(1);
}
process.stdout.write(`schedulemini: ${dest} (${size} bytes)\n`);
