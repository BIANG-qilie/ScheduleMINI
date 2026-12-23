import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_DISPLAY_NAME } from "@/lib/config";

const root = new URL("../../", import.meta.url);

const renamed = [
  "src/lib/config.ts",
  "src/App.tsx",
  "index.html",
  "src/components/UpdatePrompt.tsx",
  "src/components/WeeklyReportStory.tsx",
  "src/lib/weekly-report-copy.json",
  "src/lib/widget-snapshot.ts",
  "src/cli/present.ts",
  "src/cli/execute.ts",
  "src/lib/mark-widget.ts",
  "README.md",
  "AGENTS.md",
  "docs/acceptance.md",
  "docs/release.md",
  "skills/schedulemini/SKILL.md",
  ".github/workflows/release.yml",
  "src-tauri/src/lib.rs",
  "src-tauri/tauri.conf.json",
  "src-tauri/tauri.android.conf.json",
  "src-tauri/gen/android/app/src/main/res/values/strings.xml",
  "e2e/settings.spec.ts",
  "e2e/update-prompt.spec.ts",
];

function text(path: string) {
  return readFileSync(new URL(path, root), "utf8");
}

describe("念念笔记这个名字", () => {
  it("界面常量是念念笔记，允许列表里不再出现小日程", () => {
    expect(APP_DISPLAY_NAME).toBe("念念笔记");
    for (const path of renamed) {
      expect(text(path), path).not.toContain("小日程");
    }
  });

  it("仓库名、包名、identifier、命令、中继地址、公钥、版本都不跟着改", () => {
    const pkg = JSON.parse(text("package.json")) as { name: string; version: string };
    expect(pkg.name).toBe("desktop-schedule-widget");
    expect(pkg.version).toBe("0.3.11");
    const tauri = JSON.parse(text("src-tauri/tauri.conf.json")) as {
      identifier: string;
      plugins: { updater: { pubkey: string; endpoints: string[] } };
    };
    expect(tauri.identifier).toBe("com.desktop.schedule");
    expect(tauri.plugins.updater.pubkey).toBe(
      "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQ5QzRDNUNEQkYwMjFGREYKUldUZkh3Sy96Y1hFU1FCTnFySnUzTkNlMElTTjh2WUY3WG5sUDlkUVZmOFFSRXltazNYd015UU8K",
    );
    expect(tauri.plugins.updater.endpoints).toEqual([
      "https://static-host-e3n8jbll-schedulemini.sealosgzg.site/schedulemini/latest.json",
      "https://github.com/BIANG-qilie/ScheduleMINI/releases/latest/download/latest.json",
    ]);
    expect(text("src/lib/sync/relay.ts")).toContain(
      'export const BUILTIN_SYNC_RELAY_URL =\n  "https://ejdibhezdfvv.sealosgzg.site"',
    );
    expect(text("src/lib/weekly-report-state.ts")).toContain(
      'export const WEEKLY_REPORT_STATE_KEY = "xiaoricheng-weekly-report"',
    );
    expect(text("src/cli/present.ts")).toContain("schedulemini — 念念笔记");
    const scope = text("src-tauri/capabilities/default.json");
    expect(scope).toContain('"identifier": "fs:scope"');
    expect(scope).not.toContain("$HOME/**");
    expect(scope).not.toContain("$HOME/*");
  });
});
