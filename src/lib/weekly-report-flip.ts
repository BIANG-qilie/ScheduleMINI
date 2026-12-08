export const FLIP_CLICK_MS = 420;
export const FLIP_RELEASE_MS = 260;

/** 向前翻：角度从 180 收到 0，小于 110 就落页。向后翻：角度从 0 收到 180，大于 70 就落页。 */
export function flipCommit(angle: number, forward: boolean): boolean {
  return forward ? angle < 110 : angle > 70;
}
