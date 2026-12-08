import {
  WEEKDAY_LABELS,
  formatTagLabel,
  type ScheduleItem,
  type ScheduleTag,
} from "@/lib/config";

export type PublicItem = {
  id: string;
  title: string;
  note?: string;
  start: string;
  end: string;
  recurrence: "weekly" | "once";
  weekdays: number[];
  date?: string;
  endDate?: string;
  tag: ScheduleTag;
  owner: "self" | "partner" | "shared";
  enabled: boolean;
  skippedDates: string[];
  timezone: string;
};

const OWNER_ZH = {
  self: "自己",
  partner: "对方",
  shared: "共同",
} as const;

export function toPublicItem(item: ScheduleItem, timezone: string): PublicItem {
  const recurrence = item.recurrence === "once" ? "once" : "weekly";
  const owner = item.owner ?? "self";
  const tag = (item.tag ?? "work") as ScheduleTag;
  const out: PublicItem = {
    id: item.id,
    title: item.title,
    start: item.start,
    end: item.end,
    recurrence,
    weekdays: [...item.weekdays],
    tag,
    owner,
    enabled: item.enabled,
    skippedDates: [...(item.skippedDates ?? [])],
    timezone,
  };
  if (item.note?.trim()) out.note = item.note.trim();
  if (item.date) out.date = item.date;
  if (item.endDate) out.endDate = item.endDate;
  return out;
}

export function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function formatHumanItem(item: PublicItem) {
  const when =
    item.recurrence === "once"
      ? (item.date ?? "")
      : `每周${[...item.weekdays]
          .sort((a, b) => a - b)
          .map((day) => WEEKDAY_LABELS[day] ?? String(day))
          .join("")}`;
  return [
    item.title,
    when,
    `${item.start}–${item.end}`,
    OWNER_ZH[item.owner],
    formatTagLabel(item.tag),
    item.id,
  ]
    .filter(Boolean)
    .join("  ");
}

export const HELP = `schedulemini — 念念笔记

  schedulemini add --title "下午会议" --date 2026-12-01 --start 14:00 --end 15:00 --owner self --tag work --json
  schedulemini add --title "站会" --weekly 1,2,3,4,5 --start 09:30 --end 10:00 --owner self --json
  schedulemini list --date 2026-12-01 --owner all --json
  schedulemini now --owner all --json
  schedulemini next --owner all --json
  schedulemini show <id> --json
  schedulemini skip <id> --date YYYY-MM-DD --json
  schedulemini edit <id> --title "新标题" --json
  schedulemini delete <id> --json
  schedulemini unskip <id> --date YYYY-MM-DD --json
  schedulemini day show --date YYYY-MM-DD --json
  schedulemini day note --date YYYY-MM-DD --text "短记" --json
  schedulemini day add-photo --date YYYY-MM-DD --file ./a.jpg --json
  schedulemini day remove-photo --date YYYY-MM-DD --photo <id> --json
  schedulemini day delete --date YYYY-MM-DD --json
  schedulemini anniversary list --json
  schedulemini anniversary add --name "在一起" --date YYYY-MM-DD --json
  schedulemini countdown list --json
  schedulemini countdown set <id> --json
  schedulemini activity --json
  schedulemini add ... --dry-run --json

日期 YYYY-MM-DD，时间 HH:mm。--weekly 用 0–6（0 是周日）。
没写 --owner 时记成自己。没写 --tag 时记成生活。
--json 给程序读。--dry-run 只打印将写入的内容。
照片只报张数和标识，不输出像素。记录册只列出这次更新之后的改动。

退出码：0 成功，2 用法，3 校验，4 找不到，5 读写或锁，6 还没打开过应用。
`;
