---
name: schedulemini
description: 用本机命令 schedulemini 读写小日程。用户要记一条日程、查看今天或接下来、取消某一次出现时使用。日期先按 Asia/Shanghai 写成 YYYY-MM-DD，时间用 HH:mm。给程序看的结果一律加 --json。
---

# 小日程命令

先跑 `schedulemini --version`，确认本机命令可用。

相对日期按 **Asia/Shanghai** 换成 `YYYY-MM-DD` 再传入。时间只写 `HH:mm`。`--weekly` 用 `0`–`6`，`0` 是周日。

用户没说给对方、也没说共同时，不要传 `--owner partner` 或 `--owner shared`。没写 `--owner` 时命令记成自己。没写 `--tag` 时记成生活。

重复创建前先 `list` 或 `show`。已有同一条时命令返回原来的 `id`，`created` 为 false。需要再记一条才加 `--force`。

不要删除日程，不要改 `config.json` 原文，也不要把整份配置放进上下文。

## 命令

```bash
schedulemini add --title "下午会议" --date 2026-12-01 --start 14:00 --end 15:00 --owner self --tag work --json
schedulemini add --title "站会" --weekly 1,2,3,4,5 --start 09:30 --end 10:00 --owner self --json
schedulemini list --date 2026-12-01 --owner all --json
schedulemini now --owner all --json
schedulemini next --owner all --json
schedulemini show <id> --json
schedulemini skip <id> --date YYYY-MM-DD --json
schedulemini add ... --dry-run --json
```

- `add`：`--date` 与 `--weekly` 二选一。结束钟点早于开始是跨一夜。跨过不止一夜时加 `--end-date`。
- `list`：没写 `--owner` 时只列自己。`--date` 只留这一天真正出现的条目。
- `now` / `next`：没写 `--owner` 时只看自己。`next` 看未来 7 天。
- `skip`：取消周循环的一次，写入 `skippedDates`。
- `--dry-run`：只打印将写入的对象，退出码 0。

## 退出码

| 码 | 含义 |
| --- | --- |
| 0 | 成功。`now` / `next` 没有条目时也是 0，JSON 里 `item` 为 null |
| 2 | 用法不对 |
| 3 | 配置或条目校验失败，磁盘上的配置保持原样 |
| 4 | 没有这条 id |
| 5 | 读写或锁失败 |
| 6 | 还没有配置。先打开一次小日程 |

`--json` 时成功对象在 stdout，失败对象在 stderr：`ok`、`timezone`、`exitCode`、`error`。`ok: true` 且退出码 0 才是成功。

成功的条目带 `id`、`title`、`start`、`end`、`recurrence`、`weekdays`、`tag`、`owner`（`self` / `partner` / `shared`）、`timezone`。`add` 看 `created` 和 `id`。`duplicate: true` 表示没有新写一条。

## 安装

安装包会把 `schedulemini` 所在目录放进用户 PATH，并把本文件复制到：

- Cursor：`%USERPROFILE%\.cursor\skills\schedulemini\`（macOS / Linux：`~/.cursor/skills/schedulemini/`）
- Claude：`%USERPROFILE%\.claude\skills\schedulemini\`（macOS / Linux：`~/.claude/skills/schedulemini/`）

手动安装时复制整个 `schedulemini` 目录到上述位置。
