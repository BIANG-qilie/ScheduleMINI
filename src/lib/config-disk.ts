import { listen } from "@tauri-apps/api/event";
import { BaseDirectory, readTextFile } from "@tauri-apps/plugin-fs";
import {
  CONFIG_FILE_NAME,
  safeParseAppConfig,
  type AppConfig,
} from "@/lib/config";
import { isTauriRuntime } from "@/lib/utils";

/** 与 Rust `CONFIG_DISK_EVENT` 一致。别的进程写入 config.json 后界面重读。 */
export const CONFIG_DISK_EVENT = "config-disk-changed";

let diskEpoch = 0;

export function bumpConfigDiskEpoch() {
  diskEpoch += 1;
}

export function configDiskEpoch() {
  return diskEpoch;
}

async function readDiskConfig(): Promise<AppConfig | null> {
  const epoch = diskEpoch;
  const readOnce = async () => {
    const text = await readTextFile(CONFIG_FILE_NAME, {
      baseDir: BaseDirectory.AppConfig,
    });
    return JSON.parse(text) as unknown;
  };
  let raw: unknown;
  try {
    raw = await readOnce();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (epoch !== diskEpoch) return null;
    try {
      raw = await readOnce();
    } catch {
      return null;
    }
  }
  if (epoch !== diskEpoch) return null;
  const parsed = safeParseAppConfig(raw);
  if (!parsed.success) return null;
  return parsed.data;
}

/** 配置文件被本进程以外的写入改掉时，把磁盘内容放进当前窗口。 */
export async function subscribeConfigDisk(
  onChange: (config: AppConfig) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  let timer = 0;
  let stopped = false;
  const unlisten = await listen(CONFIG_DISK_EVENT, () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      void readDiskConfig().then((config) => {
        if (!stopped && config) onChange(config);
      });
    }, 80);
  });
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    unlisten();
  };
}
