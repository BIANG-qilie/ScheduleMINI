---
name: schedulemini
description: 用本机命令 schedulemini 读写念念笔记。用户要记一条日程、改日程、看今天或接下来、取消或恢复某一次、写「这一天」、纪念日、倒数日，或查看记录册时使用。日期先按 Asia/Shanghai 写成 YYYY-MM-DD，时间用 HH:mm。给程序看的结果一律加 --json。
---

# 念念笔记命令

先跑 `schedulemini --version`，确认本机命令可用。

相对日期按 **Asia/Shanghai** 换成 `YYYY-MM-DD` 再传入。命令本身不解析「明天」。时间只写 `HH:mm`。`--weekly` 用 `0`–`6`，`0` 是周日。

用户没说给对方、也没说共同时，不要传 `--owner partner` 或 `--owner shared`。没写 `--owner` 时命令记成自己。没写 `--tag` 时记成生活。

重复创建前先 `list` 或 `show`。已有同一条时 `add` 返回原来的 `id`，`created` 为 false。需要再记一条才加 `--force`。

未经用户明确要求，不要执行 `delete`、`day delete`、`day remove-photo` 或 `anniversary delete`。

不要改 `config.json` 原文，也不要把整份配置放进上下文。不要把照片像素放进上下文或命令输出；照片命令只报张数和标识。

命令写入会记进记录册，操作者是「我」。记录册从这次更新起才有内容，不要用旧日程的时间编历史。

## 命令

```bash
schedulemini add --title "下午会议" --date 2026-12-01 --start 14:00 --end 15:00 --owner self --tag work --json
schedulemini add --title "站会" --weekly 1,2,3,4,5 --start 09:30 --end 10:00 --owner self --json
schedulemini edit <id> --title "新标题" --start 14:00 --end 15:30 --json
schedulemini delete <id> --json
schedulemini list --date 2026-12-01 --owner all --json
schedulemini now --owner all --json
schedulemini next --owner all --json
schedulemini show <id> --json
schedulemini skip <id> --date YYYY-MM-DD --json
schedulemini unskip <id> --date YYYY-MM-DD --json
schedulemini day show --date YYYY-MM-DD --json
schedulemini day note --date YYYY-MM-DD --text "短记" --json
schedulemini day add-photo --date YYYY-MM-DD --file ./photo.jpg --json
schedulemini day remove-photo --date YYYY-MM-DD --photo <照片id> --json
schedulemini day delete --date YYYY-MM-DD --json
schedulemini anniversary list --json
schedulemini anniversary add --name "在一起" --date YYYY-MM-DD --yearly --json
schedulemini anniversary edit <id> --name "新名字" --json
schedulemini anniversary delete <id> --json
schedulemini countdown list --json
schedulemini countdown set <id> --json
schedulemini countdown clear <id> --json
schedulemini activity --json
schedulemini add ... --dry-run --json
```

- `add`：`--date` 与 `--weekly` 二选一。结束钟点早于开始是跨一夜。跨过不止一夜时加 `--end-date`。
- `edit`：只改写上的字段。`--date` 改成仅一次，`--weekly` 改成周循环。
- `delete`：按 id 删除，并写下和界面一样的墓碑。
- `list`：没写 `--owner` 时只列自己。`--date` 只留这一天真正出现的条目。
- `now` / `next`：没写 `--owner` 时只看自己。`next` 看未来 7 天。
- `skip` / `unskip`：取消或恢复周循环的一次。
- `day show`：短记，以及照片的张数和标识。没有像素。
- `day add-photo`：`--file` 可重复。单张 320 KiB，一天最多 6 张，和界面相同。
- `countdown set`：把已有日程设为倒数日。倒数日不是另一条日程。
- `activity`：只读列出记录册。空的时候说明从这次更新起才记。
- `--dry-run`：只打印将写入的对象，退出码 0。

## 退出码

| 码 | 含义 |
| --- | --- |
| 0 | 成功。`now` / `next` 没有条目时也是 0，JSON 里 `item` 为 null |
| 2 | 用法不对 |
| 3 | 配置或条目校验失败，磁盘上的配置保持原样 |
| 4 | 没有这条 id |
| 5 | 读写或锁失败 |
| 6 | 还没有配置。先打开一次念念笔记 |

`--json` 时成功对象在 stdout，失败对象在 stderr：`ok`、`timezone`、`exitCode`、`error`。`ok: true` 且退出码 0 才是成功。

成功的日程带 `id`、`title`、`start`、`end`、`recurrence`、`weekdays`、`tag`、`owner`（`self` / `partner` / `shared`）、`timezone`。`add` 看 `created` 和 `id`。`duplicate: true` 表示没有新写一条。

## 安装

安装包会把 `schedulemini` 所在目录放进用户 PATH，并把本文件复制到：

- Cursor：`%USERPROFILE%\.cursor\skills\schedulemini\`（macOS / Linux：`~/.cursor/skills/schedulemini/`）
- Claude：`%USERPROFILE%\.claude\skills\schedulemini\`（macOS / Linux：`~/.claude/skills/schedulemini/`）

手动安装时复制整个 `schedulemini` 目录到上述位置。
