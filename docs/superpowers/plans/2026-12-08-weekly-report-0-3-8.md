# 0.3.8 周报改版与更名 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把周报改成中继按邀请码解密双方切片后定稿的一份快照，列表换成 B 极简行，手机翻页跟手，桌面记录册去掉装订环并留下中缝，用户看得见的「小日程」改为「念念笔记」。

**Architecture:** 生成规则仍是 `src/lib/weekly-report.ts` 加文案库。新增 `storyFromMemberSlices` 用成员 id 字典序较小的那一份做「我」，另一份用现有 `flipOwnerForLocal` 翻成同一视角，再 `mergeItemsLww` + `applyTombstones`，然后 `buildWeeklyStory`。中继不手写第二套文案：esbuild 把该函数和 `encryptPayload` / `decryptPayload` 打进 `sync-relay/weekly-story-bundle.mjs`，`server.mjs` 只负责路由、并发锁和密文存放。客户端列表和故事只渲染中继返回的定稿。定稿用空的 `dayOverrides` 和 `cycleStartHour = 7`，因为切片里没有这两项，两端才能是同一份。

**Tech Stack:** Tauri 2、React、TypeScript、Vite、Vitest、Tailwind、Node 20 中继（`sync-relay/server.mjs`）、现有 AES-GCM（`src/lib/sync/crypto.ts`）、esbuild 0.28。

## Global Constraints

- 中文 UI；anti-defensive-writing；本地优先无账号
- 配置校验失败不得静默回退样例日程
- fs:scope 不得含 $HOME/**
- 不改中继 URL（仍 https://ejdibhezdfvv.sealosgzg.site）、nginx、签名公钥
- 不 bump package.json 到 0.3.8、不打安装包、不部署中继（除非用户另说）
- 仓库名 ScheduleMINI / 包名 desktop-schedule-widget / identifier com.desktop.schedule / 命令 schedulemini 不改
- localStorage 键 xiaoricheng-* 保留；周报正文不再从中展示
- 不合并 PR #67；正式发版等用户开口

每一条任务都遵守上面这些约束。本计划不改 `package.json` 的 `version`（保持 `0.3.7`），不改 `src/lib/sync/relay.ts` 里的 `BUILTIN_SYNC_RELAY_URL`，不改 `src-tauri/tauri.conf.json` 里 `plugins.updater.pubkey` 和 `endpoints`。

---

## File Structure

| 路径 | 职责 |
| --- | --- |
| `src/lib/weekly-report.ts` | 只改 `formatWeekRange`。周界、`buildWeeklyStory`、`weekBlurb`、`toastCopy` 的规则不动 |
| `src/lib/weekly-report-room.ts` | 新建。两份切片 → 一份 `WeeklyStory` + `cast` |
| `src/lib/weekly-report-flip.ts` | 新建。翻页阈值和时长，纯函数 |
| `src/lib/weekly-report-errors.ts` | 新建。中继错误码 → 四句界面文案 |
| `src/lib/weekly-report-client.ts` | 新建。打开列表 / 打开一周的顺序：ensure、再读，失败不回本地故事 |
| `src/lib/weekly-report-bundle-entry.ts` | 新建。esbuild 入口，只 re-export 中继要的函数 |
| `sync-relay/weekly-story-bundle.mjs` | 生成物，提交进仓库。Docker 镜像只靠这个文件，不靠 `node_modules` |
| `sync-relay/weekly-routes.mjs` | 新建。三条周报路由、邀请码头、密文、先写者赢 |
| `sync-relay/server.mjs` | 接入周报路由；`OPTIONS` / `POST` 放行 `X-Invite-Code`；房间上增加 `reports` Map |
| `sync-relay/README.md` | 补上三条路由。地址仍写现有 Sealos URL |
| `Dockerfile` | 把新的中继文件复制进镜像。不改端口、不改 URL |
| `src/lib/sync/relay.ts` | 三个客户端方法；`request` 多返回 `code` |
| `src/components/WeeklyReportList.tsx` | B 极简行。只画传入的摘要 |
| `src/components/weekly-report.css` | 单行 nowrap、省略号；删掉小时数样式的使用 |
| `src/components/WeeklyReportStory.tsx` | 故事由入参给定；翻页用 ref 改 `transform` |
| `src/lib/weekly-report-notify.ts` | 已配对才通知；正文来自 ensure 返回的定稿 |
| `src/lib/weekly-report-state.ts` | 键名不动。不再为定稿写入 `templateIds` |
| `src/pages/SettingsPage.tsx` | 未配对不传 `onOpenWeekly`；列表和故事走客户端加载器 |
| `src/components/ActivityLedger.tsx` | 桌面去掉 13 个环；页签留在 `.ledger-bind-row` |
| `src/index.css` | `.ledger-gutter` 收成中缝折线。手机装订样式不动 |
| `scripts/bundle-weekly-story.mjs` | 新建。打 bundle |
| 更名允许列表 | 见任务 2。只替换用户看得见的「小日程」 |

不新建第二份文案库。不改 `src/lib/weekly-report-state.ts` 的四个键名。

## 任务顺序

1. 短日期（纯函数，列表和中继都用它）
2. 更名，并锁住版本号、URL、公钥、`fs:scope`
3. 桌面记录册去环、留中缝
4. 列表 B 极简行（先吃本地算好的摘要，任务 10 换成中继）
5. 手机翻页跟手（故事仍可由本地填入参，任务 10 换成定稿）
6. `storyFromMemberSlices`
7. 打 bundle，并和客户端函数对拍
8. 中继三条路由
9. 客户端请求和四句错误
10. 接上配对入口、列表、故事、通知
11. 验收文档和全量单测

任务 4 和 5 结束时界面仍可能暂时用本地故事填数据，这样每一步都能编译、能测。任务 10 删掉这两处本地生成。任务 10 之后，周报正文只来自中继。

---

### Task 1: 短日期

**Files:**
- Modify: `src/lib/weekly-report.ts`（`formatWeekRange`，约 151–157 行）
- Test: `src/lib/weekly-report.test.ts`（「周报列表」第一则）

**Interfaces:**
- Consumes: `WeekSpan`、`dayLabel`（`src/lib/day-memory.ts`，`12月1日` 这种，无前导零）
- Produces: `formatWeekRange(span: WeekSpan): string`。连接号是 `–`（U+2013），两侧无空格。同月 `12月1日–7日`；跨月同年 `11月30日–12月6日`；跨年 `2025年12月29日–2026年1月4日`

- [ ] **Step 1: 把失败断言写进现有测试**

在 `src/lib/weekly-report.test.ts` 的 `it("从刚结束的一周往回列，每张卡是周一到周日"` 里，替换这两句期望：

```ts
    expect(formatWeekRange(weeks[0])).toBe("11月30日–12月6日");
    expect(formatWeekRange({ id: "2025-12-29", start: "2025-12-29", end: "2026-01-04" })).toBe(
      "2025年12月29日–2026年1月4日",
    );
    expect(formatWeekRange({ id: "2026-12-01", start: "2026-12-01", end: "2026-12-07" })).toBe(
      "12月1日–7日",
    );
```

`reportWeeks` 的长度、周一周日断言保持原样。

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report.test.ts -t "从刚结束的一周往回列"`

Expected: FAIL。收到的仍是带空格的 `11月30日 – 12月6日`（U+2013 两侧各有一个空格），与 `11月30日–12月6日` 不符。

- [ ] **Step 3: 改 `formatWeekRange`**

用下面的函数整体替换 `src/lib/weekly-report.ts` 里的 `formatWeekRange`：

```ts
export function formatWeekRange(span: WeekSpan) {
  const dash = "–";
  const startYear = span.start.slice(0, 4);
  const endYear = span.end.slice(0, 4);
  if (startYear !== endYear) {
    return `${startYear}年${dayLabel(span.start)}${dash}${endYear}年${dayLabel(span.end)}`;
  }
  const startMonth = span.start.slice(5, 7);
  const endMonth = span.end.slice(5, 7);
  if (startMonth !== endMonth) {
    return `${dayLabel(span.start)}${dash}${dayLabel(span.end)}`;
  }
  const endDay = Number(span.end.slice(8, 10));
  return `${dayLabel(span.start)}${dash}${endDay}日`;
}
```

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report.test.ts -t "从刚结束的一周往回列"`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/weekly-report.ts src/lib/weekly-report.test.ts
git commit -m "feat: 周报列表日期改成极简短格式"
```

---

### Task 2: 更名，并锁住不能动的标识

**Files:**
- Create: `src/lib/display-name.test.ts`
- Modify: 下面允许列表里的每一个文件。把该文件中的「小日程」全部换成「念念笔记」
- 不改: `package.json` 的 `name` 和 `version`；`src-tauri/tauri.conf.json` 的 `identifier`、`plugins.updater.pubkey`、`plugins.updater.endpoints`；`src/lib/sync/relay.ts` 的 `BUILTIN_SYNC_RELAY_URL`；`src/lib/weekly-report-state.ts` 的键名；`docs/superpowers/specs/2026-12-08-weekly-report-0-3-8-design.md`（规格要保留旧名作为对照）；Java 包名 `com.desktop.schedule`

**Interfaces:**
- Produces: `APP_DISPLAY_NAME === "念念笔记"`。托盘菜单「打开念念笔记」，tooltip「念念笔记」。窗口标题、`index.html` 的 `<title>` 和启动页 `<h1>`、`App.tsx` 的 `document.title`、更新弹窗「念念笔记 v…」、分享文件名 `念念笔记-周报.png`、文案库 `brand`，都是「念念笔记」

允许列表（只改这些文件里的「小日程」）：

- `src/lib/config.ts`（`APP_DISPLAY_NAME`，以及占位「例如：小日程桌面端」）
- `src/App.tsx`
- `index.html`
- `src/components/UpdatePrompt.tsx`
- `src/components/WeeklyReportStory.tsx`（品牌兜底、页眉、画布文字、`念念笔记-周报.png`、分享标题）
- `src/lib/weekly-report-copy.json`（含「同一本小日程」那一句）
- `src/lib/update/release.test.ts`
- `src/lib/widget-snapshot.ts`
- `src/lib/widget-snapshot.test.ts`
- `src/pages/WidgetPage.boot.test.tsx`
- `src/cli/cli.test.ts`
- `src/cli/execute.ts`
- `src/cli/present.ts`（帮助文本变成 `schedulemini — 念念笔记`，命令名仍是 `schedulemini`）
- `src/lib/day-replay.fixtures.ts`
- `src/lib/held-out/labeled-day.ts`
- `src/lib/held-out/labeled-day.test.ts`
- `src/lib/mark-widget.ts`（联合类型里的句子一起改）
- `src/lib/mark-widget.test.ts`
- `README.md`
- `AGENTS.md`（品牌名改「念念笔记」，仓库名 ScheduleMINI 保留）
- `BUGBOT.md`
- `.cursor/BUGBOT.md`
- `docs/acceptance.md`
- `docs/android.md`
- `docs/release.md`
- `skills/schedulemini/SKILL.md`
- `.github/workflows/release.yml`
- `.github/workflows/widget-apk.yml`
- `src-tauri/Cargo.toml` 的 `description`
- `src-tauri/src/lib.rs`（菜单和 tooltip）
- `src-tauri/src/config_sync.rs`（写进 shell 配置的注释 `# 小日程`）
- `src-tauri/tauri.conf.json` 的 `productName` 和两个窗口 `title`
- `src-tauri/tauri.android.conf.json` 的 `title`
- `src-tauri/gen/android/app/src/main/res/values/strings.xml`
- `src-tauri/gen/android/app/src/main/java/com/desktop/schedule/ApkInstaller.kt`
- `src-tauri/gen/android/app/src/main/java/com/desktop/schedule/BootWatch.kt`
- `src-tauri/gen/android/widget-render/src/main/java/com/desktop/schedule/widget/WidgetRender.kt`
- `src-tauri/gen/android/widget-render/src/main/java/com/desktop/schedule/widget/MarkWidgetRender.kt`
- `src-tauri/gen/android/widget-render/src/main/res/layout/widget_schedule.xml`
- `src-tauri/gen/android/widget-render/src/main/res/layout/widget_schedule_narrow.xml`
- `src-tauri/gen/android/widget-render/src/main/res/values/strings.xml`
- `src-tauri/gen/android/widget-render/src/test/java/com/desktop/schedule/widget/ScheduleWidgetRemoteViewsTest.kt`
- `e2e/combined-layout.spec.ts`
- `e2e/phone.spec.ts`
- `e2e/settings.spec.ts`
- `e2e/update-prompt.spec.ts`

- [ ] **Step 1: 写会失败的约束测试**

新建 `src/lib/display-name.test.ts`：

```ts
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
    expect(pkg.version).toBe("0.3.7");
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
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/display-name.test.ts`

Expected: FAIL。`APP_DISPLAY_NAME` 仍是 `小日程`，或某个允许列表文件仍包含 `小日程`。

- [ ] **Step 3: 按允许列表替换**

对允许列表里每个文件，把「小日程」四个字全部换成「念念笔记」。不要改文件名，不要改 `schedulemini`、`ScheduleMINI`、`desktop-schedule-widget`、`com.desktop.schedule`、`xiaoricheng-weekly-report`、`xiaoricheng-weekly-report-open`、`xiaoricheng-widget-geometry`、`xiaoricheng-reminder-fired`。

`src/lib/weekly-report-copy.json` 里 42 处都要换，包括 `brand` 和「同一本小日程，装得下两边。」

`src/components/WeeklyReportStory.tsx` 里硬编码的兜底品牌、`小日程 · 我们的一周`、画布 `fillText`、分享标题、`defaultPath` 和 `link.download` 都换成「念念笔记」。文件名是 `念念笔记-周报.png`。

`src-tauri/src/lib.rs`：

```rust
        MenuItem::with_id(app, "show_settings", "打开念念笔记", true, None::<&str>)?;
```

```rust
        .tooltip("念念笔记")
```

`src-tauri/tauri.conf.json` 只改 `productName` 和两个 `title`，改成「念念笔记」。`identifier` 和 updater 块保持原样。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/display-name.test.ts src/lib/widget-snapshot.test.ts src/lib/mark-widget.test.ts src/lib/weekly-report.test.ts src/cli/cli.test.ts src/pages/WidgetPage.boot.test.tsx`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/display-name.test.ts src src-tauri index.html README.md AGENTS.md BUGBOT.md .cursor/BUGBOT.md docs/acceptance.md docs/android.md docs/release.md skills/schedulemini/SKILL.md .github/workflows/release.yml .github/workflows/widget-apk.yml e2e/combined-layout.spec.ts e2e/phone.spec.ts e2e/settings.spec.ts e2e/update-prompt.spec.ts
git commit -m "feat: 用户可见名称改为念念笔记"
```

提交前看 `git diff -- package.json src/lib/sync/relay.ts src-tauri/tauri.conf.json`。`package.json` 不应出现在 diff 里。`tauri.conf.json` 的 diff 只有 `productName` 和两个 `title`。`relay.ts` 不应出现。

---

### Task 3: 桌面记录册去掉装订环

**Files:**
- Modify: `src/components/ActivityLedger.tsx`（桌面分支，约 512–521 行的 `<Stitches count={13} />`）
- Modify: `src/index.css`（`.ledger-gutter`，约 1544–1553 行）
- Test: `src/components/ActivityLedger.test.tsx`（「周报页签挂在装订处，不进书脊」）

**Interfaces:**
- Consumes: 现有 `WeekTab`、`ledger-spread`、`ledger-gutter`、`ledger-bind-row`
- Produces: 桌面 `.ledger-desk` 内没有 `.ledger-stitches`。`.ledger-gutter` 仍在左右页之间。周报按钮仍在 `.ledger-bind-row` 里，不在 `.ledger-gutter` 里。手机 `.ledger-binding` 里的 11 个环保留

- [ ] **Step 1: 补失败断言**

在桌面断言 `expect(deskTab.closest(".ledger-gutter")).toBeNull()` 后面加上：

```ts
    expect(document.querySelector(".ledger-desk .ledger-stitches")).toBeNull();
    expect(document.querySelector(".ledger-desk .ledger-gutter")).not.toBeNull();
```

手机那半段已有的 `ledger-binding` / 无 gutter 断言不要删。

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/components/ActivityLedger.test.tsx -t "周报页签挂在装订处"`

Expected: FAIL。`.ledger-desk .ledger-stitches` 不是 null（桌面仍渲染 13 个环）。

- [ ] **Step 3: 删桌面环，改中缝**

`ActivityLedger.tsx` 桌面 return 里，`.ledger-bind-row` 只留页签，删掉 `<Stitches count={13} />`：

```tsx
        <div className="ledger-bind-row">
          {onOpenWeekly ? <WeekTab onOpen={onOpenWeekly} /> : null}
        </div>
```

`Binding`（手机）里的 `<Stitches count={11} />` 保持不动。

`src/index.css` 用下面的规则替换现有 `.ledger-gutter`：

```css
.ledger-gutter {
  background: linear-gradient(
    90deg,
    transparent 0 8px,
    rgba(40, 22, 10, 0.55) 8px 10px,
    transparent 10px
  );
}
```

`.ledger-spread` 的三列（`minmax(0, 1fr) 18px minmax(0, 1fr)`）不改。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/components/ActivityLedger.test.tsx`

Expected: PASS。手机页签仍在 `.ledger-binding`，桌面没有环，中缝节点还在。

- [ ] **Step 5: Commit**

```bash
git add src/components/ActivityLedger.tsx src/components/ActivityLedger.test.tsx src/index.css
git commit -m "feat: 桌面记录册去掉装订环，中缝改成书脊折线"
```

---

### Task 4: 列表 B 极简行

**Files:**
- Modify: `src/components/WeeklyReportList.tsx`
- Modify: `src/components/weekly-report.css`
- Modify: `src/pages/SettingsPage.tsx`（调用处暂时仍从本地日程算出 rows，任务 10 替换）
- Test: `src/components/WeeklyReportList.test.tsx`

**Interfaces:**
- Consumes: `REPORT_SHARED_COLOR`（`#f3a6a0`）
- Produces:

```ts
export type WeeklyReportRow = {
  weekId: string;
  range: string;
  blurb: string;
  justEnded: boolean;
};

export function WeeklyReportList(props: {
  rows: readonly WeeklyReportRow[];
  selfColor: string;
  partnerColor: string;
  error: string | null;
  layout: "phone" | "desk";
  onClose: () => void;
  onOpenWeek: (weekId: string) => void;
}): JSX.Element
```

一行从左到右：三个颜色点（我、对方、共同）、`range`、可选的「刚结束」、`blurb`。没有小时数。`justEnded` 为假时不出现「刚结束」。`error` 非空时在列表上方显示这一句，不另造日程。

- [ ] **Step 1: 写失败测试**

新建 `src/components/WeeklyReportList.test.tsx`：

```tsx
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPORT_SHARED_COLOR } from "@/lib/weekly-report";
import { WeeklyReportList } from "@/components/WeeklyReportList";

afterEach(() => cleanup());

const rows = [
  {
    weekId: "2026-11-30",
    range: "11月30日–12月6日",
    blurb: "这一周的晚饭写得很长，长到一行里放不下，后面应该被省略",
    justEnded: true,
  },
  {
    weekId: "2026-11-23",
    range: "11月23日–29日",
    blurb: "上一周",
    justEnded: false,
  },
];

describe("周报极简行", () => {
  it("一行里有三个色点、短日期、行内刚结束和提要，没有小时", () => {
    const onOpenWeek = vi.fn();
    render(
      <WeeklyReportList
        rows={rows}
        selfColor="#0f766e"
        partnerColor="#a21caf"
        error={null}
        layout="desk"
        onClose={vi.fn()}
        onOpenWeek={onOpenWeek}
      />,
    );
    const latest = screen.getByRole("button", { name: /11月30日–12月6日/ });
    expect(latest.textContent).toContain("刚结束");
    expect(latest.textContent).toContain(rows[0].blurb);
    expect(latest.textContent).not.toMatch(/\d+(\.\d+)?h/);
    expect(latest.querySelectorAll("i")).toHaveLength(3);
    const dots = [...latest.querySelectorAll("i")].map((node) => node.getAttribute("style"));
    expect(dots[0]).toContain("#0f766e");
    expect(dots[1]).toContain("#a21caf");
    expect(dots[2]).toContain(REPORT_SHARED_COLOR);
    expect(latest.className).toContain("report-week-row");
    fireEvent.click(latest);
    expect(onOpenWeek).toHaveBeenCalledWith("2026-11-30");
    const older = screen.getByRole("button", { name: /11月23日–29日/ });
    expect(older.textContent).not.toContain("刚结束");
  });

  it("错误句单独出现，不补行", () => {
    render(
      <WeeklyReportList
        rows={[]}
        selfColor="#0f766e"
        partnerColor="#a21caf"
        error="周报没有取到"
        layout="phone"
        onClose={vi.fn()}
        onOpenWeek={vi.fn()}
      />,
    );
    expect(screen.getByText("周报没有取到")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /月/ })).toBeNull();
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/components/WeeklyReportList.test.tsx`

Expected: FAIL。`WeeklyReportList` 还不接受 `rows`，或按钮里仍有小时数和 `report-week-card`。

- [ ] **Step 3: 换成极简行，并让设置页先能编译**

用下面的文件替换 `src/components/WeeklyReportList.tsx`：

```tsx
import { REPORT_SHARED_COLOR } from "@/lib/weekly-report";
import "./weekly-report.css";

export type WeeklyReportRow = {
  weekId: string;
  range: string;
  blurb: string;
  justEnded: boolean;
};

export function WeeklyReportList({
  rows,
  selfColor,
  partnerColor,
  error,
  layout,
  onClose,
  onOpenWeek,
}: {
  rows: readonly WeeklyReportRow[];
  selfColor: string;
  partnerColor: string;
  error: string | null;
  layout: "phone" | "desk";
  onClose: () => void;
  onOpenWeek: (weekId: string) => void;
}) {
  return (
    <div className="report-list" role="dialog" aria-label="周报">
      <button type="button" className="report-list-scrim" aria-label="关闭" onClick={onClose} />
      <div className={layout === "phone" ? "report-list-sheet" : "report-list-panel"}>
        {layout === "phone" ? <div className="report-list-handle" /> : null}
        <div className="report-list-head">
          <h2 className="report-list-title">周报</h2>
          <p className="report-list-sub">按周一到周日</p>
        </div>
        {error ? <p className="report-list-error">{error}</p> : null}
        <div className="report-week-list">
          {rows.map((row) => (
            <button
              key={row.weekId}
              type="button"
              className="report-week-row"
              onClick={() => onOpenWeek(row.weekId)}
            >
              <i className="report-dot" style={{ background: selfColor }} />
              <i className="report-dot" style={{ background: partnerColor }} />
              <i className="report-dot" style={{ background: REPORT_SHARED_COLOR }} />
              <span className="report-week-range">{row.range}</span>
              {row.justEnded ? <span className="report-week-just">刚结束</span> : null}
              <span className="report-week-line">{row.blurb}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
```

在 `weekly-report.css` 末尾追加（保留旧的 `.report-week-card` 规则也无妨，组件不再使用它们）：

```css
.report-list-error {
  margin: 0 0 8px;
  color: var(--color-accent);
  font-size: 13px;
}
.report-week-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  border: 0;
  background: transparent;
  padding: 8px 2px;
  text-align: left;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.report-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 999px;
}
.report-week-row .report-week-range,
.report-week-just {
  flex: none;
}
.report-week-row .report-week-line {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

`SettingsPage.tsx` 在渲染 `WeeklyReportList` 之前，用现有的周报函数临时算出 rows，让这一步能编译。任务 10 会删掉这段：

```tsx
  const reportRows = useMemo(() => {
    const weeks = reportWeeks(new Date(), earliestReportDay(config.items));
    return weeks.map((span, index) => {
      const facts = summarizeWeek(config.items, span, config.dayOverrides, config.gridStartHour);
      return {
        weekId: span.id,
        range: formatWeekRange(span),
        blurb: weekBlurb(facts),
        justEnded: index === 0,
      };
    });
  }, [config.items, config.dayOverrides, config.gridStartHour]);
```

把列表调用改成：

```tsx
        <WeeklyReportList
          rows={reportRows}
          selfColor={config.couple.selfColor}
          partnerColor={config.couple.partnerColor}
          error={null}
          layout={narrow ? "phone" : "desk"}
          onClose={() => setReportListOpen(false)}
          onOpenWeek={openReport}
        />
```

补上对应 import：`earliestReportDay`、`formatWeekRange`、`reportWeeks`、`summarizeWeek`、`weekBlurb`。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/components/WeeklyReportList.test.tsx`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/components/WeeklyReportList.tsx src/components/WeeklyReportList.test.tsx src/components/weekly-report.css src/pages/SettingsPage.tsx
git commit -m "feat: 周报列表改成极简行"
```

---

### Task 5: 手机翻页跟手

**Files:**
- Create: `src/lib/weekly-report-flip.ts`
- Modify: `src/components/WeeklyReportStory.tsx`（`go`、`onPointerMove`、`finishDrag`）
- Test: `src/lib/weekly-report-flip.test.ts`
- Test: `src/components/WeeklyReportStory.test.tsx`

**Interfaces:**
- Produces:

```ts
export const FLIP_CLICK_MS = 420;
export const FLIP_RELEASE_MS = 260;
export function flipCommit(angle: number, forward: boolean): boolean
```

`forward === true` 时 `angle < 110` 为提交；`forward === false` 时 `angle > 70` 为提交。动画帧里不调用 `setTurn` / `setIndex`。角度写到 `leafRef.current.style.transform`。故事仍由现有 `useStory` 在打开时算一次；任务 10 再换成定稿入参。不增加「滑动翻页」说明文字。

- [ ] **Step 1: 写失败测试**

新建 `src/lib/weekly-report-flip.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { FLIP_CLICK_MS, FLIP_RELEASE_MS, flipCommit } from "@/lib/weekly-report-flip";

describe("周报翻页阈值", () => {
  it("向前小于 110 度提交，向后大于 70 度提交", () => {
    expect(flipCommit(109, true)).toBe(true);
    expect(flipCommit(110, true)).toBe(false);
    expect(flipCommit(70, false)).toBe(false);
    expect(flipCommit(71, false)).toBe(true);
    expect(FLIP_CLICK_MS).toBe(420);
    expect(FLIP_RELEASE_MS).toBe(260);
  });
});
```

新建 `src/components/WeeklyReportStory.test.tsx`。用一份最小 `AppConfig`：从 `defaultConfig()` 来，塞一条周一日程，让故事至少两页。测试读源码，锁住动画循环不 `setTurn`：

```tsx
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("周报翻页不逐帧重画", () => {
  it("动画循环只改叶子的 transform", () => {
    const src = readFileSync(new URL("./WeeklyReportStory.tsx", import.meta.url), "utf8");
    const start = src.indexOf("const tick = (now: number) => {");
    expect(start).toBeGreaterThan(-1);
    const tick = src.slice(start, src.indexOf("frame.current = requestAnimationFrame(tick)", start));
    expect(tick).toContain("leafRef.current.style.transform");
    expect(tick).not.toContain("setTurn");
    expect(tick).not.toContain("setIndex");
    expect(tick).not.toContain("buildWeeklyStory");
    expect(src).not.toContain("滑动翻页");
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report-flip.test.ts src/components/WeeklyReportStory.test.tsx`

Expected: FAIL。`weekly-report-flip` 模块不存在，或 `tick` 里仍有 `setTurn`。

- [ ] **Step 3: 加上纯函数，并改故事组件的动画循环**

新建 `src/lib/weekly-report-flip.ts`：

```ts
export const FLIP_CLICK_MS = 420;
export const FLIP_RELEASE_MS = 260;

/** 向前翻：角度从 180 收到 0，小于 110 就落页。向后翻：角度从 0 收到 180，大于 70 就落页。 */
export function flipCommit(angle: number, forward: boolean): boolean {
  return forward ? angle < 110 : angle > 70;
}
```

在 `WeeklyReportStory` 里增加 `const leafRef = useRef<HTMLDivElement>(null)`，并从 `@/lib/weekly-report-flip` 引入 `FLIP_CLICK_MS`、`FLIP_RELEASE_MS`、`flipCommit`。

把 `go` 里的 `tick` 换成（`forward` 是 `to > safeIndex`）：

```tsx
    const started = performance.now();
    const fromAngle = forward ? 180 : 0;
    const toAngle = forward ? 0 : 180;
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / FLIP_CLICK_MS);
      const eased = 1 - (1 - t) ** 3;
      const angle = fromAngle + (toAngle - fromAngle) * eased;
      if (leafRef.current) leafRef.current.style.transform = `rotateX(${angle}deg)`;
      if (t < 1) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      setIndex(to);
      setTurn(null);
    };
```

`go` 在启动 `tick` 之前仍 `setTurn` 一次，用来挂上叶子。之后帧不再 `setTurn`。

`onPointerMove` 在已经 `setTurn` 挂上叶子之后，不要每帧 `setTurn`。角度只写 `leafRef`。第一次越过 12px 时 `setTurn` 一次，挂上叶子和底下那一页。

`finishDrag` 用 `flipCommit(currentTurn.angle, currentTurn.to > currentTurn.from)` 决定是否提交。提交后的收束循环同样只写 `leafRef.current.style.transform`，时长用 `FLIP_RELEASE_MS`。收束结束才 `setIndex` 和 `setTurn(null)`。不提交则 `setTurn(null)`。

叶子节点加上 ref：

```tsx
              <div
                ref={leafRef}
                className="report-leaf"
                data-report-sheet="leaf"
                style={{ transform: `rotateX(${turn.angle}deg)` }}
              >
```

`useStory` 先留着。不要在这一步改 `SettingsPage` 的故事调用。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report-flip.test.ts src/components/WeeklyReportStory.test.tsx src/lib/weekly-report.test.ts`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/weekly-report-flip.ts src/lib/weekly-report-flip.test.ts src/components/WeeklyReportStory.tsx src/components/WeeklyReportStory.test.tsx
git commit -m "feat: 周报翻页跟手且不逐帧改文案"
```

---

### Task 6: 两份切片合成一份故事

**Files:**
- Create: `src/lib/weekly-report-room.ts`
- Test: `src/lib/weekly-report-room.test.ts`

**Interfaces:**
- Consumes: `buildWeeklyStory`、`formatWeekRange`、`previewWeek`、`weekBlurb`、`shiftDateKey`、`mergeItemsLww`、`mergeTombstones`、`applyTombstones`、`flipOwnerForLocal`、`ensureHolidayData`、`DEFAULT_SELF_COLOR`、`DEFAULT_PARTNER_COLOR`、`PersonSlice`
- Produces:

```ts
export type WeeklyReportCast = {
  selfName: string;
  partnerName: string;
  selfColor: string;
  partnerColor: string;
};

export async function storyFromMemberSlices(args: {
  slices: { memberId: string; slice: PersonSlice }[];
  weekId: string;
  now: Date;
  previousTemplateIds?: Record<string, string>;
}): Promise<
  | { ok: true; story: WeeklyStory; cast: WeeklyReportCast; range: string; blurb: string }
  | { ok: false; error: "missing_slice" | "bad_week" | "future_week" }
>
```

视角：`memberId` 用 `localeCompare` 升序，第一份是「我」，第二份的 `owner` 经 `flipOwnerForLocal` 后再合并。`dayOverrides` 传 `{}`，`cycleStartHour` 传 `7`。`previousTemplateIds` 传给 `buildWeeklyStory` 的 state。没有上一份时传 `{}`。`weekId` 必须是已经结束的那个周一：`previewWeek(zonedTime(shiftDateKey(weekId, 7), "00:00")).id === weekId`，并且 `weekId <= previewWeek(now).id`。更晚的周一返回 `future_week`。不够两份切片返回 `missing_slice`。空日程数组仍算一份切片，照样生成。

- [ ] **Step 1: 写失败测试**

新建 `src/lib/weekly-report-room.test.ts`：

```ts
import { beforeAll, describe, expect, it } from "vitest";
import type { ScheduleItem } from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import { buildWeeklyStory, previewWeek, zonedTime } from "@/lib/weekly-report";
import { emptyWeeklyReportState } from "@/lib/weekly-report-state";
import type { PersonSlice } from "@/lib/sync/couple";
import { storyFromMemberSlices } from "@/lib/weekly-report-room";

beforeAll(async () => {
  await ensureHolidayData();
});

function item(partial: Partial<ScheduleItem> & Pick<ScheduleItem, "id" | "title" | "owner">): ScheduleItem {
  return {
    start: "09:00",
    end: "12:00",
    weekdays: [1],
    enabled: true,
    recurrence: "weekly",
    tag: "life",
    skippedDates: [],
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...partial,
  } as ScheduleItem;
}

function slice(items: ScheduleItem[], selfName: string, selfColor: string): PersonSlice {
  return { items, selfName, selfColor, doc: "shared-v2", deletedItems: {} };
}

const now = zonedTime("2026-12-08", "10:00");
const weekId = "2026-11-30";

describe("房间周报定稿", () => {
  it("成员 id 较小的一方是我，句子与直接调用 buildWeeklyStory 相同", async () => {
    const mine = item({ id: "a", title: "我的课", owner: "self" });
    const theirs = item({ id: "b", title: "对方的课", owner: "self", start: "14:00", end: "16:00" });
    const result = await storyFromMemberSlices({
      now,
      weekId,
      slices: [
        { memberId: "m-b", slice: slice([theirs], "乙", "#a21caf") },
        { memberId: "m-a", slice: slice([mine], "甲", "#0f766e") },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cast).toEqual({
      selfName: "甲",
      partnerName: "乙",
      selfColor: "#0f766e",
      partnerColor: "#a21caf",
    });
    expect(result.range).toBe("11月30日–12月6日");
    const direct = buildWeeklyStory(
      [mine, { ...theirs, owner: "partner" }],
      { id: weekId, start: weekId, end: "2026-12-06" },
      {},
      emptyWeeklyReportState(),
      7,
    );
    expect(result.story.pages).toEqual(direct.pages);
    expect(result.story.facts).toEqual(direct.facts);
    expect(result.blurb.length).toBeGreaterThan(0);
  });

  it("只有一份切片、未来周、非周一分别拒绝", async () => {
    const only = await storyFromMemberSlices({
      now,
      weekId,
      slices: [{ memberId: "m-a", slice: slice([], "甲", "#0f766e") }],
    });
    expect(only).toEqual({ ok: false, error: "missing_slice" });
    const future = previewWeek(now).id;
    const later = await storyFromMemberSlices({
      now,
      weekId: "2026-12-07",
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(later).toEqual({ ok: false, error: "future_week" });
    expect(future < "2026-12-07").toBe(true);
    const bad = await storyFromMemberSlices({
      now,
      weekId: "2026-12-01",
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(bad).toEqual({ ok: false, error: "bad_week" });
  });

  it("上一份 templateIds 会推进 pickLine", async () => {
    const first = await storyFromMemberSlices({
      now,
      weekId,
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = await storyFromMemberSlices({
      now,
      weekId,
      previousTemplateIds: first.story.templateIds,
      slices: [
        { memberId: "m-a", slice: slice([], "甲", "#0f766e") },
        { memberId: "m-b", slice: slice([], "乙", "#a21caf") },
      ],
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.story.templateIds).not.toEqual(first.story.templateIds);
  });
});
```

`2026-12-08` 周二的 `previewWeek` 是 `2026-11-30`。`2026-12-07` 是下一个周一，尚未结束，所以是 `future_week`。`2026-12-01` 是周二，是 `bad_week`。

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report-room.test.ts`

Expected: FAIL。找不到 `@/lib/weekly-report-room`。

- [ ] **Step 3: 实现 `storyFromMemberSlices`**

新建 `src/lib/weekly-report-room.ts`：

```ts
import { DEFAULT_PARTNER_COLOR, DEFAULT_SELF_COLOR, shiftDateKey, type ScheduleItem } from "@/lib/config";
import { ensureHolidayData } from "@/lib/holidays";
import {
  applyTombstones,
  flipOwnerForLocal,
  mergeItemsLww,
  mergeTombstones,
  type PersonSlice,
} from "@/lib/sync/couple";
import {
  buildWeeklyStory,
  formatWeekRange,
  previewWeek,
  weekBlurb,
  zonedTime,
  type WeeklyStory,
} from "@/lib/weekly-report";
import { emptyWeeklyReportState } from "@/lib/weekly-report-state";

export type WeeklyReportCast = {
  selfName: string;
  partnerName: string;
  selfColor: string;
  partnerColor: string;
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

function colorOr(value: string, fallback: string) {
  return HEX.test(value) ? value : fallback;
}

function isReviewMonday(weekId: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekId)) return false;
  const nextMonday = shiftDateKey(weekId, 7);
  return previewWeek(zonedTime(nextMonday, "00:00")).id === weekId;
}

export async function storyFromMemberSlices(args: {
  slices: { memberId: string; slice: PersonSlice }[];
  weekId: string;
  now: Date;
  previousTemplateIds?: Record<string, string>;
}): Promise<
  | { ok: true; story: WeeklyStory; cast: WeeklyReportCast; range: string; blurb: string }
  | { ok: false; error: "missing_slice" | "bad_week" | "future_week" }
> {
  if (!isReviewMonday(args.weekId)) return { ok: false, error: "bad_week" };
  if (args.weekId > previewWeek(args.now).id) return { ok: false, error: "future_week" };
  if (args.slices.length < 2) return { ok: false, error: "missing_slice" };
  await ensureHolidayData();
  const [self, partner] = [...args.slices].sort((a, b) => a.memberId.localeCompare(b.memberId));
  const selfItems = (self.slice.items ?? []).map((it) => ({
    ...it,
    owner: it.owner ?? "self",
  }));
  const partnerItems: ScheduleItem[] = (partner.slice.items ?? []).map((it) => ({
    ...it,
    owner: flipOwnerForLocal(it.owner),
    ownerId: it.ownerId || partner.memberId,
  }));
  const items = applyTombstones(
    mergeItemsLww(selfItems, partnerItems),
    mergeTombstones(self.slice.deletedItems, partner.slice.deletedItems),
  );
  const span = { id: args.weekId, start: args.weekId, end: shiftDateKey(args.weekId, 6) };
  const state = emptyWeeklyReportState();
  state.templateIds = { ...(args.previousTemplateIds ?? {}) };
  const story = buildWeeklyStory(items, span, {}, state, 7);
  const cast: WeeklyReportCast = {
    selfName: self.slice.selfName.trim() || "我",
    partnerName: partner.slice.selfName.trim() || "对方",
    selfColor: colorOr(self.slice.selfColor, DEFAULT_SELF_COLOR),
    partnerColor: colorOr(partner.slice.selfColor, DEFAULT_PARTNER_COLOR),
  };
  return {
    ok: true,
    story,
    cast,
    range: formatWeekRange(span),
    blurb: weekBlurb(story.facts),
  };
}
```

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report-room.test.ts`

Expected: PASS。空周走 tone 第 2 组，这一组有 8 句，所以第二轮的 `templateIds.tone` 与第一轮不同。

- [ ] **Step 5: Commit**

```bash
git add src/lib/weekly-report-room.ts src/lib/weekly-report-room.test.ts
git commit -m "feat: 用双方切片定稿同一份周报"
```

---

### Task 7: 打出中继能 import 的生成包

**Files:**
- Create: `src/lib/weekly-report-bundle-entry.ts`
- Create: `scripts/bundle-weekly-story.mjs`
- Create: `sync-relay/weekly-story-bundle.mjs`（生成后提交）
- Modify: `package.json` 的 `scripts`，只加 `bundle:weekly-story`。不改 `version`，不改 `name`
- Test: `src/lib/weekly-report-bundle.test.ts`

**Interfaces:**
- Produces: `sync-relay/weekly-story-bundle.mjs` 的具名导出 `storyFromMemberSlices`、`previewWeek`、`encryptPayload`、`decryptPayload`、`normalizeInviteCode`、`toastCopy`。Node 直接 `import` 这个文件，输出与 Vitest 里的 `storyFromMemberSlices` 深比较相等

- [ ] **Step 1: 写失败测试**

新建 `src/lib/weekly-report-bundle.test.ts`：

```ts
import { beforeAll, describe, expect, it } from "vitest";
import { ensureHolidayData } from "@/lib/holidays";
import type { PersonSlice } from "@/lib/sync/couple";
import { storyFromMemberSlices } from "@/lib/weekly-report-room";
import { zonedTime } from "@/lib/weekly-report";

beforeAll(async () => {
  await ensureHolidayData();
});

describe("中继生成包", () => {
  it("与客户端 storyFromMemberSlices 同一份故事", async () => {
    const bundle = await import("../../sync-relay/weekly-story-bundle.mjs");
    const slices = [
      {
        memberId: "m-a",
        slice: { items: [], selfName: "甲", selfColor: "#0f766e", doc: "shared-v2", deletedItems: {} } as PersonSlice,
      },
      {
        memberId: "m-b",
        slice: { items: [], selfName: "乙", selfColor: "#a21caf", doc: "shared-v2", deletedItems: {} } as PersonSlice,
      },
    ];
    const now = zonedTime("2026-12-08", "10:00");
    const fromClient = await storyFromMemberSlices({ slices, weekId: "2026-11-30", now });
    const fromBundle = await bundle.storyFromMemberSlices({ slices, weekId: "2026-11-30", now });
    expect(fromBundle).toEqual(fromClient);
    expect(typeof bundle.encryptPayload).toBe("function");
    expect(typeof bundle.decryptPayload).toBe("function");
    expect(bundle.normalizeInviteCode("ab-12")).toBe("AB12");
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report-bundle.test.ts`

Expected: FAIL。找不到 `sync-relay/weekly-story-bundle.mjs`。

- [ ] **Step 3: 写入口和打包脚本，生成并提交 bundle**

新建 `src/lib/weekly-report-bundle-entry.ts`：

```ts
export { storyFromMemberSlices } from "@/lib/weekly-report-room";
export { previewWeek, toastCopy } from "@/lib/weekly-report";
export { decryptPayload, encryptPayload, normalizeInviteCode } from "@/lib/sync/crypto";
```

新建 `scripts/bundle-weekly-story.mjs`：

```js
import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["src/lib/weekly-report-bundle-entry.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: "sync-relay/weekly-story-bundle.mjs",
  alias: { "@": "./src" },
  define: { "import.meta.env.VITE_SYNC_RELAY_URL": "undefined" },
  logLevel: "info",
});
```

`define` 只让被打进包里的 `import.meta.env` 读取不抛错。不要改 `src/lib/sync/relay.ts` 的 `BUILTIN_SYNC_RELAY_URL`。

`package.json` 的 `scripts` 增加一行，别的键不动：

```json
    "bundle:weekly-story": "node scripts/bundle-weekly-story.mjs",
```

Run: `npm run bundle:weekly-story`

Expected: 写出 `sync-relay/weekly-story-bundle.mjs`，进程退出码 0。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report-bundle.test.ts src/lib/display-name.test.ts`

Expected: PASS。`display-name` 仍证明 `package.json` 的 `version` 是 `0.3.7`。

- [ ] **Step 5: Commit**

```bash
git add src/lib/weekly-report-bundle-entry.ts scripts/bundle-weekly-story.mjs sync-relay/weekly-story-bundle.mjs src/lib/weekly-report-bundle.test.ts package.json
git commit -m "build: 把周报生成打进中继可导入的包"
```

---

### Task 8: 中继三条周报路由

**Files:**
- Create: `sync-relay/weekly-routes.mjs`
- Modify: `sync-relay/server.mjs`
- Modify: `Dockerfile`（多复制两个文件，不改 URL）
- Modify: `sync-relay/README.md`（API 一节追加三条）
- Test: `src/lib/sync/weekly-report-relay.test.ts`

**Interfaces:**
- Consumes: bundle 的 `storyFromMemberSlices`、`previewWeek`、`encryptPayload`、`decryptPayload`、`normalizeInviteCode`、`toastCopy`
- Produces:
  - `GET /v1/rooms/:code/weekly-reports` → `{ reports: [{ weekId, start, end, range, blurb, justEnded }] }`，按 `weekId` 从新到旧
  - `GET /v1/rooms/:code/weekly-reports/:weekId` → `{ story, cast, range, blurb }`；没有则 404 `{ error: "not_found" }`
  - `POST /v1/rooms/:code/weekly-reports/ensure` body `{ weekId }` → 同上形状的新快照或已有快照
  - 邀请码：请求头 `X-Invite-Code`，或 body 的 `inviteCode`。两个都有则必须规范化后相同，否则 403 `{ error: "invite_mismatch" }`。都没有则 401 `{ error: "missing_invite" }`。与 `:code` 规范化后不同则 403 `{ error: "invite_mismatch" }`
  - 解密失败 422 `{ error: "decrypt_failed" }`，不写入
  - 不足两份切片 422 `{ error: "missing_slice" }`，不写入
  - `bad_week` / `future_week` 400，不写入
  - 已有该周：返回原快照，成员切片后来变了也不覆盖
  - 同一周并发：后到的请求等到先写的那份，返回同一 `story`
  - 房间对象不增加 `inviteCode` 字段。落盘值是密文字符串，`JSON.parse` 该字符串会抛错
  - 旧的 `GET /v1/rooms/:code`、`PUT` 成员、照片块不要求这个头

`justEnded` 在读的时候算：`weekId === previewWeek(new Date()).id`。不写进密文。

上一份 `templateIds`：已有密文里 `weekId` 字典序最大且小于目标周的那一份，解密后取 `story.templateIds`。解不开上一份时用 `{}`，这一周仍可定稿。

- [ ] **Step 1: 写失败的中继测试**

新建 `src/lib/sync/weekly-report-relay.test.ts`。文件开头：

```ts
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptPayload, decryptPayload } from "@/lib/sync/crypto";
import { pushMemberSlice } from "@/lib/sync/relay";
import { saveWeeklyReport } from "../../../sync-relay/weekly-routes.mjs";

const PORT = 20000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
let relay: ChildProcess;

beforeAll(async () => {
  relay = spawn(process.execPath, ["sync-relay/server.mjs"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 49) throw new Error("relay did not start");
  }
  const slice = (selfName: string, selfColor: string, title: string) =>
    encryptPayload("AB12CD", {
      items: [{
        id: title,
        title,
        start: "09:00",
        end: "10:00",
        weekdays: [1],
        enabled: true,
        recurrence: "weekly",
        tag: "life",
        skippedDates: [],
        owner: "self",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }],
      selfName,
      selfColor,
      doc: "shared-v2",
      deletedItems: {},
    });
  await pushMemberSlice({
    inviteCode: "AB12CD",
    memberId: "m-a",
    name: "甲",
    color: "#0f766e",
    payload: await slice("甲", "#0f766e", "甲的课"),
    updatedAt: "2026-12-08T00:00:00.000Z",
    baseUrl: BASE,
  });
  await pushMemberSlice({
    inviteCode: "AB12CD",
    memberId: "m-b",
    name: "乙",
    color: "#a21caf",
    payload: await slice("乙", "#a21caf", "乙的课"),
    updatedAt: "2026-12-08T00:00:00.000Z",
    baseUrl: BASE,
  });
});

afterAll(() => relay?.kill());
```

成员 id `m-a` 小于 `m-b`，所以 `cast.selfName` 是「甲」。接着一个 `it`：

```ts
describe("中继周报", () => {
  it("定稿、列表、详情和拒绝", async () => {
    const missing = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`);
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: "missing_invite" });

    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const ensured = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30" }),
    });
    expect(ensured.status).toBe(200);
    const first = await ensured.json();
    expect(first.range).toBe("11月30日–12月6日");
    expect(first.story.span.id).toBe("2026-11-30");
    expect(first.cast.selfName).toBe("甲");

    const again = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30", inviteCode: "AB12CD" }),
    });
    expect(await again.json()).toEqual(first);

    const listed = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, { headers });
    const list = await listed.json();
    expect(list.reports.map((row) => row.weekId)).toEqual(["2026-11-30"]);
    expect(list.reports[0].blurb).toBe(first.blurb);
    expect(typeof list.reports[0].justEnded).toBe("boolean");

    const detail = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`, { headers });
    expect(await detail.json()).toEqual(first);

    const absent = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-23`, { headers });
    expect(absent.status).toBe(404);

    const future = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2099-01-05" }),
    });
    expect(future.status).toBe(400);
    expect(await future.json()).toEqual({ error: "future_week" });

    const mismatch = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, {
      headers: { "X-Invite-Code": "ZZZZZZ" },
    });
    expect(mismatch.status).toBe(403);

    const room = await fetch(`${BASE}/v1/rooms/AB12CD`);
    expect(room.status).toBe(200);
  });
});
```

`2099-01-05` 是周一，并且晚于任何当前的 `previewWeek`，所以 ensure 返回 400 `future_week`。`2026-11-30` 和 `2026-11-23` 都是已经结束的周一。`justEnded` 只断言是布尔值。

把下面三则 `it` 放进上面的 `describe`，紧挨第一则 `it` 之后：

```ts
  it("后来的切片盖不住已定稿", async () => {
    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const before = await (await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`, { headers })).json();
    const payload = await encryptPayload("AB12CD", {
      items: [],
      selfName: "甲",
      selfColor: "#0f766e",
      doc: "shared-v2",
      deletedItems: {},
    });
    await pushMemberSlice({
      inviteCode: "AB12CD",
      memberId: "m-a",
      name: "甲",
      color: "#0f766e",
      payload,
      updatedAt: "2026-12-09T00:00:00.000Z",
      baseUrl: BASE,
    });
    const after = await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
      method: "POST",
      headers,
      body: JSON.stringify({ weekId: "2026-11-30" }),
    });
    expect(await after.json()).toEqual(before);
  });

  it("并发 ensure 先写者赢", async () => {
    const headers = { "Content-Type": "application/json", "X-Invite-Code": "AB12CD" };
    const post = () =>
      fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`, {
        method: "POST",
        headers,
        body: JSON.stringify({ weekId: "2026-11-23" }),
      });
    const [leftRes, rightRes] = await Promise.all([post(), post()]);
    const left = await leftRes.json();
    const right = await rightRes.json();
    expect(left.story).toEqual(right.story);
    const listed = await (await fetch(`${BASE}/v1/rooms/AB12CD/weekly-reports`, { headers })).json();
    expect(listed.reports.filter((row: { weekId: string }) => row.weekId === "2026-11-23")).toHaveLength(1);
  });

  it("定稿密文不是 JSON 明文", async () => {
    const record = {
      story: { span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" }, pages: [{ id: "cover" }] },
      cast: { selfName: "甲", partnerName: "乙", selfColor: "#0f766e", partnerColor: "#a21caf" },
      range: "11月30日–12月6日",
      blurb: "这一周写在这里。",
    };
    const cipher = await saveWeeklyReport("AB12CD", record);
    expect(() => JSON.parse(cipher)).toThrow();
    expect(await decryptPayload("AB12CD", cipher)).toEqual(record);
  });
```

「后来的切片」这一则放在第一则 ensure 之后，用同一个中继进程。

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/sync/weekly-report-relay.test.ts`

Expected: FAIL。路由 404，或 `saveWeeklyReport` 未导出。

- [ ] **Step 3: 实现路由并接进 server**

新建 `sync-relay/weekly-routes.mjs`：

```js
import {
  decryptPayload,
  encryptPayload,
  normalizeInviteCode,
  previewWeek,
  storyFromMemberSlices,
} from "./weekly-story-bundle.mjs";

const tails = new Map();

function enqueue(key, fn) {
  const prev = tails.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  tails.set(key, run.then(() => undefined, () => undefined));
  return run;
}

export function inviteHeader(req, body, roomCode) {
  const rawHeader = req.headers["x-invite-code"];
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || "";
  const fromBody = body && typeof body.inviteCode === "string" ? body.inviteCode : "";
  if (header && fromBody && normalizeInviteCode(header) !== normalizeInviteCode(fromBody)) {
    return { status: 403, error: "invite_mismatch" };
  }
  const raw = header || fromBody;
  if (!raw) return { status: 401, error: "missing_invite" };
  const code = normalizeInviteCode(raw);
  if (!code || code !== roomCode) return { status: 403, error: "invite_mismatch" };
  return { code };
}

export async function saveWeeklyReport(code, record) {
  return encryptPayload(code, record);
}

export async function handleWeeklyReports({ req, res, method, parts, code, rooms, ensureRoom, json, readBody }) {
  if (parts[3] !== "weekly-reports") return false;
  const weekPart = parts[4] ? decodeURIComponent(parts[4]) : "";
  const isEnsure = weekPart === "ensure" && !parts[5];
  const isDetail = Boolean(weekPart) && weekPart !== "ensure" && !parts[5];
  const isList = !weekPart;
  if (parts[5] || (!isEnsure && !isDetail && !isList)) {
    json(res, 404, { error: "not_found" });
    return true;
  }
  if (isEnsure && method !== "POST") {
    json(res, 405, { error: "method_not_allowed" });
    return true;
  }
  if (!isEnsure && method !== "GET") {
    json(res, 405, { error: "method_not_allowed" });
    return true;
  }
  let body = {};
  if (method === "POST") {
    try {
      body = await readBody(req);
    } catch {
      json(res, 400, { error: "bad_json" });
      return true;
    }
  }
  const invite = inviteHeader(req, body, code);
  if (invite.error) {
    json(res, invite.status, { error: invite.error });
    return true;
  }

  const readOne = async (cipher) => decryptPayload(invite.code, cipher);

  if (isList) {
    const room = rooms.get(code);
    const reportsMap = room?.reports;
    if (!reportsMap || reportsMap.size === 0) {
      json(res, 200, { reports: [] });
      return true;
    }
    try {
      const nowId = previewWeek(new Date()).id;
      const reports = [];
      for (const [weekId, cipher] of [...reportsMap.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
        const stored = await readOne(cipher);
        reports.push({
          weekId,
          start: stored.story.span.start,
          end: stored.story.span.end,
          range: stored.range,
          blurb: stored.blurb,
          justEnded: weekId === nowId,
        });
      }
      json(res, 200, { reports });
    } catch {
      json(res, 422, { error: "decrypt_failed" });
    }
    return true;
  }

  if (isDetail) {
    const cipher = rooms.get(code)?.reports?.get(weekPart);
    if (!cipher) {
      json(res, 404, { error: "not_found" });
      return true;
    }
    try {
      json(res, 200, await readOne(cipher));
    } catch {
      json(res, 422, { error: "decrypt_failed" });
    }
    return true;
  }

  const weekId = String(body.weekId || "");
  await enqueue(`${code}:${weekId}`, async () => {
    const room = ensureRoom(code);
    if (!room.reports) room.reports = new Map();
    const existing = room.reports.get(weekId);
    if (existing) {
      try {
        json(res, 200, await readOne(existing));
      } catch {
        json(res, 422, { error: "decrypt_failed" });
      }
      return;
    }
    const persons = [...room.persons.values()];
    if (persons.length < 2) {
      json(res, 422, { error: "missing_slice" });
      return;
    }
    const slices = [];
    try {
      for (const person of persons) {
        const slice = await decryptPayload(invite.code, person.payload);
        slices.push({ memberId: person.memberId, slice });
      }
    } catch {
      json(res, 422, { error: "decrypt_failed" });
      return;
    }
    let previous = {};
    const older = [...room.reports.keys()].filter((id) => id < weekId).sort();
    const prevId = older[older.length - 1];
    if (prevId) {
      try {
        previous = (await readOne(room.reports.get(prevId))).story.templateIds || {};
      } catch {
        previous = {};
      }
    }
    const built = await storyFromMemberSlices({
      slices,
      weekId,
      now: new Date(),
      previousTemplateIds: previous,
    });
    if (!built.ok) {
      const status = built.error === "missing_slice" ? 422 : 400;
      json(res, status, { error: built.error });
      return;
    }
    if (room.reports.has(weekId)) {
      json(res, 200, await readOne(room.reports.get(weekId)));
      return;
    }
    const record = { story: built.story, cast: built.cast, range: built.range, blurb: built.blurb };
    const cipher = await saveWeeklyReport(invite.code, record);
    if (room.inviteCode) delete room.inviteCode;
    room.reports.set(weekId, cipher);
    json(res, 200, record);
  });
  return true;
}
```

`server.mjs` 的 `json()` 和 `OPTIONS` 两处：

```js
    "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Invite-Code",
```

`ensureRoom` 初始化加上 `reports: new Map()`，并在旧房间上 `if (!room.reports) room.reports = new Map()`。

在 `parts[3] && !isWait && !personId && !isBlobs` 这个 404 之前插入：

```js
  const { handleWeeklyReports } = await import("./weekly-routes.mjs");
  const handled = await handleWeeklyReports({
    req,
    res,
    method: req.method,
    parts,
    code,
    rooms,
    ensureRoom,
    json,
    readBody,
  });
  if (handled) return;
```

把 `import` 放到文件顶部，不要放在请求里。顶部：

```js
import { handleWeeklyReports } from "./weekly-routes.mjs";
```

`Dockerfile` 换成：

```dockerfile
# Sync relay only — for Railway / Fly / any container host
FROM node:20-alpine
WORKDIR /app
COPY sync-relay/server.mjs sync-relay/weekly-routes.mjs sync-relay/weekly-story-bundle.mjs ./
ENV PORT=8787
EXPOSE 8787
CMD ["node", "server.mjs"]
```

`sync-relay/README.md` 的 API 列表追加：

```markdown
- `GET /v1/rooms/:code/weekly-reports` → 已定稿摘要。请求头 `X-Invite-Code` 必须等于房间码
- `GET /v1/rooms/:code/weekly-reports/:weekId` → 该周定稿。没有则 404
- `POST /v1/rooms/:code/weekly-reports/ensure` → body `{ "weekId" }`。没有就解密双方切片并定稿，已有则返回原份

定稿在内存里以邀请码密文存放。邀请码不写入房间字段。地址仍是 `https://ejdibhezdfvv.sealosgzg.site`。
```

不要在 README 里改健康检查 URL。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/sync/weekly-report-relay.test.ts src/lib/sync/two-client.test.ts`

Expected: PASS。旧的双人同步测试仍然通过。若端口冲突，沿用 two-client 的随机端口写法，不要改它的端口常量。

- [ ] **Step 5: Commit**

```bash
git add sync-relay/weekly-routes.mjs sync-relay/server.mjs sync-relay/README.md Dockerfile src/lib/sync/weekly-report-relay.test.ts
git commit -m "feat: 中继按邀请码定稿周报"
```

---

### Task 9: 客户端请求和四句错误

**Files:**
- Modify: `src/lib/sync/relay.ts`（`request` 增加 `code`；三个新函数）
- Create: `src/lib/weekly-report-errors.ts`
- Create: `src/lib/weekly-report-client.ts`
- Test: `src/lib/weekly-report-client.test.ts`

**Interfaces:**
- Consumes: `normalizeInviteCode`、`previewWeek`、`notifyWeek`、`toastCopy`、`WeeklyStory`、`WeeklyReportCast`
- Produces:

```ts
export function weeklyReportErrorMessage(input: { status?: number; code?: string }): string

export async function loadWeeklyReportList(args: {
  inviteCode: string;
  now: Date;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; rows: WeeklyReportRow[] } | { ok: false; message: string }>

export async function loadWeeklyReportStory(args: {
  inviteCode: string;
  weekId: string;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; story: WeeklyStory; cast: WeeklyReportCast }
  | { ok: false; message: string }
>
```

`weeklyReportErrorMessage`：

| `code` 或状态 | 返回 |
| --- | --- |
| `decrypt_failed` | 周报打不开 |
| `missing_slice` | 这一周还没有双方的记录 |
| `not_found` 或 status 404 | 这一周还没有定稿 |
| 其他，含网络失败和 5xx | 周报没有取到 |

`loadWeeklyReportList`：先 `POST ensure` `previewWeek(now).id`；若 `notifyWeek(now).id` 不同，再 ensure 那一周；然后 `GET` 列表。任一步失败就返回对应短句，不返回行。`loadWeeklyReportStory`：先 `GET` 详情；404 或 `not_found` 时再 `POST ensure` 这个 `weekId`；ensure 成功则返回 `story` 和 `cast`；失败返回短句。两个函数都不 import `buildWeeklyStory`。

`request` 的失败分支增加 `code: typeof data.error === "string" ? data.error : undefined`。原有 `error` 字符串行为不变。

- [ ] **Step 1: 写失败测试**

新建 `src/lib/weekly-report-client.test.ts`：

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { zonedTime } from "@/lib/weekly-report";
import { weeklyReportErrorMessage } from "@/lib/weekly-report-errors";
import { loadWeeklyReportList, loadWeeklyReportStory } from "@/lib/weekly-report-client";

const BASE = "http://relay.test";
const story = {
  span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
  facts: {
    span: { id: "2026-11-30", start: "2026-11-30", end: "2026-12-06" },
    selfMinutes: 0,
    partnerMinutes: 0,
    sharedMinutes: 0,
    totalMinutes: 0,
    sharedByTag: {},
    blocks: [],
  },
  pages: [],
  templateIds: {},
};
const cast = { selfName: "甲", partnerName: "乙", selfColor: "#0f766e", partnerColor: "#a21caf" };
const record = { story, cast, range: "11月30日–12月6日", blurb: "这一周写在这里。" };

function stub(routes: Record<string, { status: number; body: unknown }>) {
  const calls: { method: string; url: string; invite: string | null; body: string }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method || "GET";
    const headers = new Headers(init?.headers);
    calls.push({
      method,
      url,
      invite: headers.get("X-Invite-Code"),
      body: typeof init?.body === "string" ? init.body : "",
    });
    const hit = routes[`${method} ${url}`];
    if (!hit) throw new Error(`unexpected ${method} ${url}`);
    return new Response(JSON.stringify(hit.body), { status: hit.status, headers: { "Content-Type": "application/json" } });
  };
  return { calls, fetchImpl };
}

describe("周报客户端", () => {
  it("四句错误", () => {
    expect(weeklyReportErrorMessage({ code: "decrypt_failed" })).toBe("周报打不开");
    expect(weeklyReportErrorMessage({ code: "missing_slice" })).toBe("这一周还没有双方的记录");
    expect(weeklyReportErrorMessage({ status: 404, code: "not_found" })).toBe("这一周还没有定稿");
    expect(weeklyReportErrorMessage({ status: 500 })).toBe("周报没有取到");
  });

  it("周二只确保刚结束的一周，再拉列表", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports`]: {
        status: 200,
        body: { reports: [{ weekId: "2026-11-30", start: "2026-11-30", end: "2026-12-06", range: record.range, blurb: record.blurb, justEnded: true }] },
      },
    });
    const result = await loadWeeklyReportList({
      inviteCode: "ab-12cd",
      now: zonedTime("2026-12-08", "10:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(result).toEqual({
      ok: true,
      rows: [{ weekId: "2026-11-30", range: record.range, blurb: record.blurb, justEnded: true }],
    });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`,
      `GET ${BASE}/v1/rooms/AB12CD/weekly-reports`,
    ]);
    expect(calls[0].invite).toBe("AB12CD");
    expect(calls[0].body).toContain("2026-11-30");
  });

  it("周一 08:00 前先确保预览周，再确保通知周", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports`]: { status: 200, body: { reports: [] } },
    });
    await loadWeeklyReportList({
      inviteCode: "AB12CD",
      now: zonedTime("2026-12-07", "07:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(calls.filter((call) => call.method === "POST").map((call) => JSON.parse(call.body).weekId)).toEqual([
      "2026-11-30",
      "2026-11-23",
    ]);
    expect(calls.at(-1)?.method).toBe("GET");
  });

  it("ensure 缺切片时不再拉列表", async () => {
    const { calls, fetchImpl } = stub({
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 422, body: { error: "missing_slice" } },
    });
    const result = await loadWeeklyReportList({
      inviteCode: "AB12CD",
      now: zonedTime("2026-12-08", "10:00"),
      baseUrl: BASE,
      fetchImpl,
    });
    expect(result).toEqual({ ok: false, message: "这一周还没有双方的记录" });
    expect(calls).toHaveLength(1);
  });

  it("详情没有时再 ensure，两边都没有就停在短句", async () => {
    const found = stub({
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-30`]: { status: 404, body: { error: "not_found" } },
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 200, body: record },
    });
    const opened = await loadWeeklyReportStory({
      inviteCode: "AB12CD",
      weekId: "2026-11-30",
      baseUrl: BASE,
      fetchImpl: found.fetchImpl,
    });
    expect(opened.ok && opened.story.span.id).toBe("2026-11-30");
    const missing = stub({
      [`GET ${BASE}/v1/rooms/AB12CD/weekly-reports/2026-11-23`]: { status: 404, body: { error: "not_found" } },
      [`POST ${BASE}/v1/rooms/AB12CD/weekly-reports/ensure`]: { status: 404, body: { error: "not_found" } },
    });
    const closed = await loadWeeklyReportStory({
      inviteCode: "AB12CD",
      weekId: "2026-11-23",
      baseUrl: BASE,
      fetchImpl: missing.fetchImpl,
    });
    expect(closed).toEqual({ ok: false, message: "这一周还没有定稿" });
  });

  it("加载器不调用本地故事", () => {
    const src = readFileSync(new URL("./weekly-report-client.ts", import.meta.url), "utf8");
    expect(src).not.toContain("buildWeeklyStory");
  });
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report-client.test.ts`

Expected: FAIL。模块不存在。

- [ ] **Step 3: 实现错误句和加载器**

新建 `src/lib/weekly-report-errors.ts`：

```ts
export function weeklyReportErrorMessage(input: { status?: number; code?: string }): string {
  if (input.code === "decrypt_failed") return "周报打不开";
  if (input.code === "missing_slice") return "这一周还没有双方的记录";
  if (input.code === "not_found" || input.status === 404) return "这一周还没有定稿";
  return "周报没有取到";
}
```

`request` 的失败类型改成 `{ ok: false; error: string; status?: number; code?: string }`。失败返回加上 `code`：

```ts
        code: typeof data.error === "string" ? data.error : undefined,
```

成功路径不变。新增三个函数，都把 `X-Invite-Code` 设为 `normalizeInviteCode(inviteCode)`：

```ts
export async function listWeeklyReports(inviteCode: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<{ reports?: WeeklyReportSummary[] }>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports`,
    { headers: { "X-Invite-Code": code } },
    baseUrl,
  );
}

export async function fetchWeeklyReport(inviteCode: string, weekId: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<FinalizedWeeklyReport>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/${encodeURIComponent(weekId)}`,
    { headers: { "X-Invite-Code": code } },
    baseUrl,
  );
}

export async function ensureWeeklyReport(inviteCode: string, weekId: string, baseUrl?: string | null) {
  const code = normalizeInviteCode(inviteCode);
  return request<FinalizedWeeklyReport>(
    `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/ensure`,
    {
      method: "POST",
      headers: { "X-Invite-Code": code },
      body: JSON.stringify({ weekId }),
    },
    baseUrl,
  );
}
```

类型放在 `relay.ts`：

```ts
export type WeeklyReportSummary = {
  weekId: string;
  start: string;
  end: string;
  range: string;
  blurb: string;
  justEnded: boolean;
};

export type FinalizedWeeklyReport = {
  story: WeeklyStory;
  cast: WeeklyReportCast;
  range: string;
  blurb: string;
};
```

`WeeklyStory` 从 `@/lib/weekly-report` 引入，`WeeklyReportCast` 从 `@/lib/weekly-report-room` 引入。

新建 `src/lib/weekly-report-client.ts`：

```ts
import type { WeeklyReportRow } from "@/components/WeeklyReportList";
import { normalizeInviteCode } from "@/lib/sync/crypto";
import {
  ensureWeeklyReport,
  fetchWeeklyReport,
  listWeeklyReports,
  resolveRelayBaseUrl,
  type FinalizedWeeklyReport,
} from "@/lib/sync/relay";
import { notifyWeek, previewWeek, type WeeklyStory } from "@/lib/weekly-report";
import type { WeeklyReportCast } from "@/lib/weekly-report-room";
import { weeklyReportErrorMessage } from "@/lib/weekly-report-errors";

type Args = {
  inviteCode: string;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
};

type StoryOk = { ok: true; story: WeeklyStory; cast: WeeklyReportCast };
type Fail = { ok: false; message: string };

function failOf(status: number | undefined, code: string | undefined): Fail {
  return { ok: false, message: weeklyReportErrorMessage({ status, code }) };
}

async function viaFetch(args: Args, path: string, init?: RequestInit): Promise<
  { ok: true; data: FinalizedWeeklyReport & { reports?: WeeklyReportRow[] } } | { ok: false; status?: number; code?: string }
> {
  const code = normalizeInviteCode(args.inviteCode);
  const res = await args.fetchImpl!(`${resolveRelayBaseUrl(args.baseUrl)}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-Invite-Code": code,
    },
  });
  const data = (await res.json().catch(() => ({}))) as FinalizedWeeklyReport & {
    error?: string;
    reports?: WeeklyReportRow[];
  };
  if (!res.ok) return { ok: false, status: res.status, code: data.error };
  return { ok: true, data };
}

async function ensure(args: Args, weekId: string): Promise<StoryOk | Fail> {
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/ensure`;
  if (args.fetchImpl) {
    const res = await viaFetch(args, path, { method: "POST", body: JSON.stringify({ weekId }) });
    if (!res.ok) return failOf(res.status, res.code);
    return { ok: true, story: res.data.story, cast: res.data.cast };
  }
  const res = await ensureWeeklyReport(args.inviteCode, weekId, args.baseUrl);
  if (!res.ok) return failOf(res.status, res.code);
  return { ok: true, story: res.data.story, cast: res.data.cast };
}

export async function loadWeeklyReportList(
  args: Args & { now: Date },
): Promise<{ ok: true; rows: WeeklyReportRow[] } | Fail> {
  const preview = previewWeek(args.now);
  const notify = notifyWeek(args.now);
  const first = await ensure(args, preview.id);
  if (!first.ok) return first;
  if (notify.id !== preview.id) {
    const second = await ensure(args, notify.id);
    if (!second.ok) return second;
  }
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports`;
  if (args.fetchImpl) {
    const res = await viaFetch(args, path);
    if (!res.ok) return failOf(res.status, res.code);
    return { ok: true, rows: res.data.reports ?? [] };
  }
  const res = await listWeeklyReports(args.inviteCode, args.baseUrl);
  if (!res.ok) return failOf(res.status, res.code);
  return {
    ok: true,
    rows: (res.data.reports ?? []).map((row) => ({
      weekId: row.weekId,
      range: row.range,
      blurb: row.blurb,
      justEnded: row.justEnded,
    })),
  };
}

export async function loadWeeklyReportStory(args: Args & { weekId: string }): Promise<StoryOk | Fail> {
  const code = normalizeInviteCode(args.inviteCode);
  const path = `/v1/rooms/${encodeURIComponent(code)}/weekly-reports/${encodeURIComponent(args.weekId)}`;
  if (args.fetchImpl) {
    const got = await viaFetch(args, path);
    if (got.ok) return { ok: true, story: got.data.story, cast: got.data.cast };
    if (weeklyReportErrorMessage({ status: got.status, code: got.code }) !== "这一周还没有定稿") {
      return failOf(got.status, got.code);
    }
  } else {
    const got = await fetchWeeklyReport(args.inviteCode, args.weekId, args.baseUrl);
    if (got.ok) return { ok: true, story: got.data.story, cast: got.data.cast };
    if (weeklyReportErrorMessage({ status: got.status, code: got.code }) !== "这一周还没有定稿") {
      return failOf(got.status, got.code);
    }
  }
  return ensure(args, args.weekId);
}
```

失败时不要构造空的 `WeeklyStory`。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report-client.test.ts src/lib/sync/two-client.test.ts`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/sync/relay.ts src/lib/weekly-report-errors.ts src/lib/weekly-report-client.ts src/lib/weekly-report-client.test.ts
git commit -m "feat: 客户端只向中继要周报"
```

---

### Task 10: 接上入口、列表、故事和通知

**Files:**
- Modify: `src/pages/SettingsPage.tsx`
- Modify: `src/components/WeeklyReportStory.tsx`
- Modify: `src/lib/weekly-report-notify.ts`
- Modify: `src/lib/weekly-report-state.ts`（只停止把定稿的 `templateIds` 写回去；键名常量一字不改）
- Test: `src/lib/weekly-report-notify.test.ts`
- Test: `src/components/ActivityLedger.test.tsx`（补一则：不传 `onOpenWeekly` 时没有「周报」按钮）

**Interfaces:**
- Consumes: `isPaired`、`loadWeeklyReportList`、`loadWeeklyReportStory`、`WeeklyReportList`、`flipCommit`、`FLIP_CLICK_MS`、`FLIP_RELEASE_MS`、`toastCopy`、`shouldNotifyWeek`
- Produces: 未配对时记录册不收到 `onOpenWeekly`，列表和故事对话框不挂。已配对打开列表时调用 `loadWeeklyReportList`，用返回的 `rows`。点一周调用 `loadWeeklyReportStory`，把 `story` 和 `cast` 传给 `WeeklyReportStory`。`WeeklyReportStory` 不再调用 `buildWeeklyStory`，也不写 `templateIds`。通知只在 `isPaired` 且 `shouldNotifyWeek` 有结果时 `ensure` 通知周；成功才 `toastCopy(story)` 并写入 `lastNotifiedWeekId`；失败不发通知，也不把 `lastNotifiedWeekId` 写成这周。看过故事时仍可写 `lastViewedWeekId`，键仍是 `xiaoricheng-weekly-report`

- [ ] **Step 1: 写失败测试**

新建 `src/lib/weekly-report-notify.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "@/lib/config";
import { zonedTime } from "@/lib/weekly-report";
import { WEEKLY_REPORT_STATE_KEY } from "@/lib/weekly-report-state";
import { tickWeeklyReport } from "@/lib/weekly-report-notify";

beforeEach(() => localStorage.removeItem(WEEKLY_REPORT_STATE_KEY));

describe("周报通知", () => {
  it("未配对不请求中继", async () => {
    const ensure = vi.fn();
    const config = defaultConfig();
    await tickWeeklyReport(config, zonedTime("2026-12-07", "09:00"), { ensure, toast: vi.fn(), isDesktop: true });
    expect(ensure).not.toHaveBeenCalled();
  });

  it("已配对用定稿的 toast，失败时不发", async () => {
    const config = defaultConfig();
    config.couple.inviteCode = "AB12CD";
    config.couple.partnerMemberId = "partner-1";
    const toast = vi.fn();
    const ensure = vi.fn(async () => ({ ok: false as const, message: "周报没有取到" }));
    await tickWeeklyReport(config, zonedTime("2026-12-07", "09:00"), { ensure, toast, isDesktop: true });
    expect(toast).not.toHaveBeenCalled();
    expect(localStorage.getItem(WEEKLY_REPORT_STATE_KEY)).toBeNull();
    ensure.mockResolvedValueOnce({
      ok: true as const,
      story: {
        span: { id: "2026-11-23", start: "2026-11-23", end: "2026-11-29" },
        facts: {},
        pages: [{ id: "tone", line: { id: "t", main: "上一周写好了", sub: "" }, chips: [] }],
        templateIds: {},
      },
      cast: { selfName: "甲", partnerName: "乙", selfColor: "#0f766e", partnerColor: "#a21caf" },
    });
    await tickWeeklyReport(config, zonedTime("2026-12-07", "09:00"), { ensure, toast, isDesktop: true });
    expect(toast).toHaveBeenCalledWith("周报到了", "上一周写好了");
    expect(localStorage.getItem(WEEKLY_REPORT_STATE_KEY)).toContain("2026-11-23");
  });
});
```

`2026-12-07 09:00`（上海）的 `notifyWeek` 是 `2026-11-23`。失败那次不写 `xiaoricheng-weekly-report`。成功那次写入 `lastNotifiedWeekId: 2026-11-23`。

在 `ActivityLedger.test.tsx` 加一则：`layout="desk"` 且不传 `onOpenWeekly` 时，`queryByRole("button", { name: "周报" })` 为 null。手机同样。

在 `WeeklyReportStory.test.tsx` 已有的 `it` 里追加：

```ts
    expect(src).not.toContain("buildWeeklyStory");
    expect(src).toContain("cast.selfName");
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `npx vitest run src/lib/weekly-report-notify.test.ts src/components/WeeklyReportStory.test.tsx src/components/ActivityLedger.test.tsx`

Expected: FAIL。`tickWeeklyReport` 还不接受第三个参数，或故事组件仍调用 `buildWeeklyStory`。

- [ ] **Step 3: 接上定稿，拆掉本地故事**

`tickWeeklyReport` 改成：

```ts
export async function tickWeeklyReport(
  config: AppConfig,
  now = new Date(),
  deps?: {
    ensure: (weekId: string) => Promise<{ ok: true; story: WeeklyStory } | { ok: false; message: string }>;
    toast: (title: string, body: string) => void;
    isDesktop: boolean;
  },
) {
  const desktop = deps?.isDesktop ?? isTauriRuntime();
  if (!desktop) return;
  if (!isPaired(config.couple) || !config.couple.inviteCode) return;
  const state = readWeeklyReportState();
  const week = shouldNotifyWeek(now, state);
  if (!week) return;
  const ensure = deps?.ensure ?? ((weekId: string) =>
    ensureWeeklyReport(config.couple.inviteCode as string, weekId, config.syncRelayUrl).then((res) => {
      if (!res.ok) {
        return { ok: false as const, message: weeklyReportErrorMessage({ status: res.status, code: res.code }) };
      }
      return { ok: true as const, story: res.data.story };
    }));
  const result = await ensure(week.id);
  if (!result.ok) return;
  const copy = toastCopy(result.story);
  if (deps) {
    writeWeeklyReportState({ ...readWeeklyReportState(), lastNotifiedWeekId: week.id });
    deps.toast(copy.title, copy.body);
    return;
  }
  writeWeeklyReportState({ ...readWeeklyReportState(), lastNotifiedWeekId: week.id });
  try {
    const sent = await sendToast(copy.title, copy.body);
    if (!sent) {
      const current = readWeeklyReportState();
      if (current.lastNotifiedWeekId === week.id) {
        writeWeeklyReportState({ ...current, lastNotifiedWeekId: "" });
      }
    }
  } catch {
    const current = readWeeklyReportState();
    if (current.lastNotifiedWeekId === week.id) {
      writeWeeklyReportState({ ...current, lastNotifiedWeekId: "" });
    }
  }
}
```

失败分支不写 `lastNotifiedWeekId`。这个函数不调用 `buildWeeklyStory`。`writeWeeklyReportState` 用展开保留已有的 `templateIds`，不要用定稿里的 `templateIds` 覆盖它。

`WeeklyReportStory` 的 props 改为：

```ts
export function WeeklyReportStory({
  story,
  cast,
  onClose,
}: {
  story: WeeklyStory;
  cast: WeeklyReportCast;
  onClose: () => void;
})
```

删掉 `useStory`。灯页和分享页用 `cast.selfName`、`cast.partnerName`、`cast.selfColor`、`cast.partnerColor`。品牌字保持任务 2 的「念念笔记」。翻页仍用任务 5 的 `leafRef` 和 `flipCommit`。打开时父组件写 `lastViewedWeekId`，组件内不要 `writeWeeklyReportState`。

`SettingsPage`：

- 删掉任务 4 的 `reportRows` useMemo（那段本地 `reportWeeks` / `summarizeWeek`）
- `onOpenWeekly={isPaired(config.couple) ? () => { setReportError(null); setReportListOpen(true); } : undefined}`
- 增加 state：`reportRows`、`reportError`、`reportStory`、`reportCast`
- `reportListOpen` 变为 true 时 `useEffect` 调用 `loadWeeklyReportList({ inviteCode: config.couple.inviteCode || "", now: new Date(), baseUrl: config.syncRelayUrl })`。成功 `setReportRows(result.rows)` 且 `setReportError(null)`。失败 `setReportRows([])` 且 `setReportError(result.message)`
- `openReport` 改为 async：`loadWeeklyReportStory(...)`。成功才 `setReportStory` / `setReportCast` / `setReportOpen(true)`，并 `writeWeeklyReportState({ ...readWeeklyReportState(), lastViewedWeekId: weekId })`，保留原来的 `templateIds` 字段但不从故事覆盖它。失败则 `setReportError(result.message)`，`setReportOpen(false)`
- 渲染故事的条件是 `reportOpen && reportStory && reportCast`

未配对时三个 state 保持关闭，effect 不发请求。

- [ ] **Step 4: 再跑，确认通过**

Run: `npx vitest run src/lib/weekly-report-notify.test.ts src/components/WeeklyReportStory.test.tsx src/components/WeeklyReportList.test.tsx src/components/ActivityLedger.test.tsx src/lib/display-name.test.ts`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/pages/SettingsPage.tsx src/components/WeeklyReportStory.tsx src/components/WeeklyReportStory.test.tsx src/lib/weekly-report-notify.ts src/lib/weekly-report-notify.test.ts src/components/ActivityLedger.test.tsx src/lib/weekly-report-state.ts
git commit -m "feat: 配对后的周报只显示中继定稿"
```

若 `weekly-report-state.ts` 没有改动，不要把它放进 `git add`。键名必须仍是 `xiaoricheng-weekly-report` 和 `xiaoricheng-weekly-report-open`。

---

### Task 11: 验收记录和全量单测

**Files:**
- Modify: `docs/acceptance.md`（在现有表格后追加 0.3.8 核对项，全部保持未勾）

**Interfaces:**
- Consumes: 任务 1–10 的完成结果
- Produces: 一份给人点验的清单。不改版本号，不部署

- [ ] **Step 1: 把未勾的核对项写进 `docs/acceptance.md`**

在文件末尾追加：

```markdown
## 0.3.8 周报与更名

| # | 核对 | 结果 |
| --- | --- | --- |
| R1 | 未配对没有周报入口，也没有单人周报 | ☐ |
| R2 | 已配对的两端，同一周是同一份定稿；之后改这周日程，定稿不变 | ☐ |
| R3 | 列表是极简行：同月 `12月1日–7日`，跨月 `11月30日–12月6日`，跨年两端带年份；「刚结束」在行内；提要超出省略 | ☐ |
| R4 | 桌面记录册左右对开，中缝是折线，没有装订环。手机仍是上沿装订 | ☐ |
| R5 | 手机周报能点页点、能滑页，翻页跟手 | ☐ |
| R6 | 界面、托盘、安装包、分享图、更新弹窗里没有「小日程」 | ☐ |
| R7 | `npm test` 通过 | ☐ |
| R8 | 在一台真实的 Windows 上，托盘 tooltip 和安装包显示名是「念念笔记」 | ☐ |

R8 不能用 CI 代替。中继部署和 0.3.8 安装包不在这次核对里打勾。地址仍是 `https://ejdibhezdfvv.sealosgzg.site`。
```

- [ ] **Step 2: 跑全量单测**

Run: `npm test`

Expected: PASS。退出码 0。

再跑：

Run: `git diff -- package.json | head -n 40`

Expected: 若有 diff，只出现 `bundle:weekly-story` 这一行脚本。`version` 仍是 `0.3.7`，`name` 仍是 `desktop-schedule-widget`。

- [ ] **Step 3: 不要做的事**

不要执行 `npm run tauri build`。不要部署 Sealos。不要改 `BUILTIN_SYNC_RELAY_URL`。不要合并 PR #67。不要把 `docs/acceptance.md` 的格子勾上。R8 留空，等用户在 Windows 上点过。

- [ ] **Step 4: Commit**

```bash
git add docs/acceptance.md
git commit -m "docs: 记下 0.3.8 周报验收项"
```

---

## 本计划不执行的发布步骤

1. 任务 1–11 的代码和测试先落在分支上。
2. 用户同意后，再把新中继部署到 `https://ejdibhezdfvv.sealosgzg.site`。nginx 和 `plugins.updater.pubkey` 不动。
3. 用户说可以发版之后，才把 `package.json` 的 version 改为 `0.3.8` 并打客户端安装包。客户端依赖新的周报接口，所以排在中继部署之后。

## Spec 对照

| 规格 | 任务 |
| --- | --- |
| 短日期三种格式、行内「刚结束」、提要省略、三个色点、无小时 | 1、4 |
| 用户可见「小日程」→「念念笔记」；技术标识和 `xiaoricheng-*` 不动 | 2 |
| 桌面左右对开、中缝折线、去掉全部桌面环；手机拍纸本保留 | 3 |
| 翻页找得到、阈值 110/70、420ms / 260ms、不逐帧重画、无说明文字 | 5 |
| 同一套 `buildWeeklyStory` / 文案库；`templateIds` 取上一份定稿；空覆盖 + 周期起点 7 | 6、7 |
| GET 列表、GET 详情、POST ensure；邀请码头；先写者赢；密文；不落邀请码 | 8 |
| 四句错误；不回本地故事、不回样例日程 | 9、10 |
| 未配对隐藏入口；打开列表的 ensure 顺序；通知用定稿 | 10 |
| `npm test`；Windows 托盘和安装包留给本机；不 bump、不部署 | 11 |
| 中继 URL、nginx、公钥、fs:scope、$HOME | 2 的约束测试；8 不改 URL |
