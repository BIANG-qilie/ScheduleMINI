import type { LucideIcon } from "lucide-react";
import { Bell, Database, Monitor, RefreshCw, Shield, Users } from "lucide-react";

export const SETTINGS_GROUPS = [
  {
    id: "us",
    label: "我们",
    phoneHint: "单人模式、名字与颜色",
    deskHint: "身份与称呼",
    icon: Users,
  },
  {
    id: "sync",
    label: "同步",
    phoneHint: "邀请对方、多端同步",
    deskHint: "中继、邀请、多端",
    icon: RefreshCw,
  },
  {
    id: "display",
    label: "显示",
    phoneHint: "节假日、周视图时段、日程标签",
    deskHint: "节假日、悬浮窗、标签",
    icon: Monitor,
  },
  {
    id: "remind",
    label: "提醒",
    phoneHint: "开始前提醒",
    deskHint: "开始前提醒",
    icon: Bell,
  },
  {
    id: "privacy",
    label: "隐私",
    phoneHint: "本机号码名单、应用黑名单",
    deskHint: "号码名单、应用黑名单",
    icon: Shield,
  },
  {
    id: "backup",
    label: "备份",
    phoneHint: "导入导出、关于",
    deskHint: "导入导出、关于",
    icon: Database,
  },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  phoneHint: string;
  deskHint: string;
  icon: LucideIcon;
}>;

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]["id"];

export function settingsGroupLabel(id: SettingsGroupId) {
  return SETTINGS_GROUPS.find((group) => group.id === id)?.label ?? "设置";
}
