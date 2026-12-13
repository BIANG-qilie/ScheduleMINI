import {
  ScheduleItemSchema,
  buildCoexistenceSharedItemFields,
  type CoexistenceFinished,
  type ItemOwner,
  type ScheduleTag,
} from "@/lib/config";

export type CoexistenceItemDraft = {
  title: string;
  note: string;
  date: string;
  start: string;
  end: string;
  tag: ScheduleTag;
  owner: ItemOwner;
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type CoexistenceCurrent = {
  id: string;
  startedAt: string;
  pauses: { pausedAt: string; resumedAt?: string }[];
};

export function draftFromCoexistenceFields(
  fields: ReturnType<typeof buildCoexistenceSharedItemFields>,
): CoexistenceItemDraft {
  return {
    title: fields.title,
    note: fields.note,
    date: fields.date,
    start: fields.start,
    end: fields.end,
    tag: fields.tag,
    owner: fields.owner,
  };
}

/** 打开结束页时的预填：和此刻直接记入会写出的字段相同。 */
export function previewCoexistenceDraft(current: CoexistenceCurrent, now = new Date()) {
  const finished: CoexistenceFinished = {
    id: current.id,
    startedAt: current.startedAt,
    endedAt: now.toISOString(),
    pauses: current.pauses,
  };
  const fields = buildCoexistenceSharedItemFields(finished);
  return {
    draft: draftFromCoexistenceFields(fields),
    netLabel: fields.note,
  };
}

export function coexistenceItemFromDraft(draft: CoexistenceItemDraft) {
  return {
    start: draft.start,
    end: draft.end,
    title: draft.title.trim(),
    note: draft.note,
    weekdays: [] as number[],
    enabled: true as const,
    recurrence: "once" as const,
    date: draft.date,
    tag: draft.tag,
    owner: draft.owner,
  };
}

/**
 * 和日程表单同一套：空标题、缺日期、时间不完整、开始与结束相同。
 * 结束钟点早于开始仍是跨日，可以记。
 */
export function validateCoexistenceItemDraft(draft: CoexistenceItemDraft): string | null {
  if (!draft.title.trim()) return "请填写标题";
  if (!DATE_RE.test(draft.date)) return "请选择日期";
  if (!TIME_RE.test(draft.start) || !TIME_RE.test(draft.end)) {
    return "请填写开始和结束时间";
  }
  if (draft.start === draft.end) return "结束时间不能与开始时间相同";
  const parsed = ScheduleItemSchema.safeParse({
    id: "coex-draft",
    ...coexistenceItemFromDraft(draft),
  });
  if (!parsed.success) {
    return parsed.error.issues[0]?.message ?? "请检查日程";
  }
  return null;
}
