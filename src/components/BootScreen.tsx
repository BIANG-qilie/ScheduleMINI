import { APP_DISPLAY_NAME } from "@/lib/config";

/** 主窗口和悬浮窗共用的启动细条。无缓存时先看到这一条，而不是一句静态文字。 */
export function BootScreen() {
  return (
    <div className="boot-screen" aria-busy="true">
      <p className="kicker">双人日程</p>
      <h1>{APP_DISPLAY_NAME}</h1>
      <span aria-hidden />
    </div>
  );
}
