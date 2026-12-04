/** 等这一帧画完，再去做会占住界面线程的事。 */
export function afterPaint() {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => resolve());
    }, 0);
  });
}
