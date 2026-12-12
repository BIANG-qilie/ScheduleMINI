import {
  BookOpen,
  Briefcase,
  BusFront,
  CodeXml,
  Coffee,
  Ellipsis,
  Gamepad2,
  GraduationCap,
  Heart,
  HeartHandshake,
  Joystick,
  MessageCircle,
  Monitor,
  Moon,
  NotebookPen,
  Phone,
  Smartphone,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type {
  CallChannel,
  GamePlatform,
  ItemOwner,
  ScheduleTag,
  WorkKind,
} from "@/lib/config";

export function choiceIcon(Icon: LucideIcon): ReactNode {
  return <Icon className="choice-ic" aria-hidden />;
}

/** 自绘抖音音符：实心，后面一层淡错位，颜色跟 currentColor。 */
export function DouyinNoteIcon({ className = "choice-ic" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <g transform="rotate(-8 12 12)">
        <path
          d="M12.2 3.2c.1 3.2 2.2 5.4 5.4 5.6.5 0 .8.4.8.9v.9c0 .5-.4.8-.9.8-1.9-.1-3.5-.8-4.6-2v7.3c0 2.3-1.9 4.1-4.2 4.1s-4.2-1.8-4.2-4.1 1.9-4.1 4.2-4.1c.4 0 .8.1 1.1.2V3.6c0-.4.3-.7.7-.7h1c.4 0 .7.3.7.3z"
          transform="translate(1.1 -0.9)"
          opacity="0.32"
        />
        <path d="M12.2 3.2c.1 3.2 2.2 5.4 5.4 5.6.5 0 .8.4.8.9v.9c0 .5-.4.8-.9.8-1.9-.1-3.5-.8-4.6-2v7.3c0 2.3-1.9 4.1-4.2 4.1s-4.2-1.8-4.2-4.1 1.9-4.1 4.2-4.1c.4 0 .8.1 1.1.2V3.6c0-.4.3-.7.7-.7h1c.4 0 .7.3.7.3z" />
      </g>
    </svg>
  );
}

const TAG_ICONS: Record<ScheduleTag, LucideIcon> = {
  work: Briefcase,
  commute: BusFront,
  study: BookOpen,
  rest: Moon,
  life: Coffee,
  call: Phone,
  game: Gamepad2,
  social: Users,
  other: Ellipsis,
};

const PLATFORM_ICONS: Record<GamePlatform, LucideIcon> = {
  mobile: Smartphone,
  pc: Monitor,
  switch: Joystick,
  other: Ellipsis,
};

const WORK_ICONS: Record<WorkKind, LucideIcon> = {
  class: GraduationCap,
  tutoring: NotebookPen,
  coding: CodeXml,
  other: Briefcase,
};

const OWNER_ICONS: Record<ItemOwner, LucideIcon> = {
  self: User,
  partner: Heart,
  shared: HeartHandshake,
};

export function tagIcon(tag: ScheduleTag) {
  return choiceIcon(TAG_ICONS[tag]);
}

export function platformIcon(platform: GamePlatform) {
  return choiceIcon(PLATFORM_ICONS[platform]);
}

export function workKindIcon(kind: WorkKind) {
  return choiceIcon(WORK_ICONS[kind]);
}

export function ownerIcon(owner: ItemOwner) {
  return choiceIcon(OWNER_ICONS[owner]);
}

export function callChannelIcon(channel: CallChannel): ReactNode {
  if (channel === "douyin") return <DouyinNoteIcon />;
  if (channel === "phone") return choiceIcon(Phone);
  if (channel === "wechat") return choiceIcon(MessageCircle);
  return choiceIcon(Ellipsis);
}
