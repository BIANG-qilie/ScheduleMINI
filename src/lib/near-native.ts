export type NearBridge = {
  start: (token: string) => void;
  stop: () => void;
  snapshot: () => string;
};

/** 只有安卓壳里有这座桥。桌面和浏览器都没有。 */
export function nearBridge(
  scope: typeof globalThis = globalThis,
): NearBridge | undefined {
  const bridge = (scope as { SmNear?: Partial<NearBridge> }).SmNear;
  if (
    !bridge ||
    typeof bridge.start !== "function" ||
    typeof bridge.stop !== "function" ||
    typeof bridge.snapshot !== "function"
  ) {
    return undefined;
  }
  return bridge as NearBridge;
}
