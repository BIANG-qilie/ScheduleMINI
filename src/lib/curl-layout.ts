/** 静止页、正在翻的叶子、底下那页共用这一张纸。底下那页不再往里缩一圈。 */
export type CurlBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function curlSheetBox(
  container: { width: number; height: number },
  inset: { side: number; bottom: number },
): CurlBox {
  return {
    left: inset.side,
    top: 0,
    width: Math.max(0, container.width - inset.side * 2),
    height: Math.max(0, container.height - inset.bottom),
  };
}

/** 方向只决定谁在上面，不改变纸的矩形。 */
export function curlLayers(
  container: { width: number; height: number },
  inset: { side: number; bottom: number },
  _direction: "earlier" | "newer",
) {
  const sheet = curlSheetBox(container, inset);
  return { settled: sheet, leaf: sheet, incoming: sheet };
}
