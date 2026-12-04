import { estimateTextWidth } from "@/lib/replay-chip";

/** 和短胶囊的 px-2、1px 边、圆点、间距一致。border-box。 */
const PAD_X = 16;
const BORDER_X = 2;
const DOT = 6;
const DOT_GAP = 6;
const TIME_GAP = 8;
const TITLE_PX = 12.5;
const TIME_PX = 10;
/** 估算偏窄时仍留出时段，宁可藏时段也不把标题挤成一个字。 */
const SLACK = 4;

/**
 * slotFrame 的像素宽度。share 是列宽里这一张卡片占的像素，
 * 再减掉左右预留。不看课时长短。
 */
export function shortCapsuleCardWidth(
  share: number,
  reserveLeft = 0,
  reserveRight = 0,
  spanRatio = 1,
) {
  return Math.max(0, share - 8 - reserveRight - reserveLeft * spanRatio);
}

/** 这一行同时放得下标题和起止时间才显示时段。 */
export function shortCapsuleShowsTime(cardWidth: number, title: string, time: string) {
  const row = cardWidth - PAD_X - BORDER_X - DOT - DOT_GAP;
  if (!(row > 0) || !time) return false;
  const titleWidth = estimateTextWidth(title, TITLE_PX);
  const timeWidth = estimateTextWidth(time, TIME_PX);
  return titleWidth + TIME_GAP + timeWidth + SLACK <= row;
}
