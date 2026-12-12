import type { ReactNode } from "react";
import {
  Briefcase,
  Gamepad2,
  Heart,
  Phone,
  Tag,
} from "lucide-react";
import {
  CALL_CHANNEL_OPTIONS,
  GAME_PLATFORM_OPTIONS,
  SCHEDULE_TAG_OPTIONS,
  WORK_KIND_OPTIONS,
  formatTagLabel,
  type CallChannel,
  type GamePlatform,
  type ItemOwner,
  type ScheduleTag,
  type WorkKind,
} from "@/lib/config";
import { cn } from "@/lib/utils";
import {
  callChannelIcon,
  choiceIcon,
  ownerIcon,
  platformIcon,
  tagIcon,
  workKindIcon,
} from "@/components/choice-icons";
import "./choice-tiles.css";

type ChoiceOption<T extends string> = {
  id: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
};

function Group({
  label,
  icon,
  hint,
  ariaLabel,
  children,
}: {
  label: string;
  icon?: ReactNode;
  hint?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="choice-group" role="group" aria-label={ariaLabel ?? label}>
      <div className="choice-label">
        {icon}
        <span>{label}</span>
      </div>
      {children}
      {hint ? <p className="choice-hint">{hint}</p> : null}
    </section>
  );
}

export function ChoiceTiles<T extends string>({
  label,
  icon,
  hint,
  ariaLabel,
  columns = 3,
  value,
  options,
  onChange,
}: {
  label: string;
  icon?: ReactNode;
  hint?: string;
  ariaLabel?: string;
  columns?: 3 | 4;
  value: T | "";
  options: ChoiceOption<T>[];
  onChange: (id: T) => void;
}) {
  return (
    <Group label={label} icon={icon} hint={hint} ariaLabel={ariaLabel}>
      <div className={cn("choice-grid", columns === 4 ? "cols-4" : "cols-3")}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="choice-tile"
            aria-pressed={value === opt.id}
            title={opt.label}
            disabled={opt.disabled}
            onClick={() => onChange(opt.id)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        ))}
      </div>
    </Group>
  );
}

export function ChoiceSegment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: ChoiceOption<T>[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="choice-seg">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          aria-pressed={value === opt.id}
          disabled={opt.disabled}
          onClick={() => onChange(opt.id)}
        >
          {opt.icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}

export function TagChoices({
  value,
  onChange,
  ariaLabel = "标签",
  hint,
}: {
  value: ScheduleTag | "";
  onChange: (tag: ScheduleTag) => void;
  ariaLabel?: string;
  hint?: string;
}) {
  return (
    <ChoiceTiles
      label="标签"
      icon={choiceIcon(Tag)}
      ariaLabel={ariaLabel}
      hint={hint}
      columns={3}
      value={value}
      options={SCHEDULE_TAG_OPTIONS.map((opt) => ({
        id: opt.id,
        label: formatTagLabel(opt.id),
        icon: tagIcon(opt.id),
      }))}
      onChange={onChange}
    />
  );
}

export function PlatformChoices({
  value,
  onChange,
  ariaLabel = "平台",
}: {
  value: GamePlatform | "";
  onChange: (platform: GamePlatform) => void;
  ariaLabel?: string;
}) {
  return (
    <ChoiceTiles
      label="平台"
      icon={choiceIcon(Gamepad2)}
      ariaLabel={ariaLabel}
      columns={4}
      value={value}
      options={GAME_PLATFORM_OPTIONS.map((opt) => ({
        id: opt.id,
        label: opt.label,
        icon: platformIcon(opt.id),
      }))}
      onChange={onChange}
    />
  );
}

export function OwnerChoices({
  value,
  onChange,
  selfLabel,
  partnerLabel,
  sharedLabel,
  ariaLabel = "归属",
  burst = 0,
}: {
  value: ItemOwner;
  onChange: (owner: ItemOwner) => void;
  selfLabel: string;
  partnerLabel: string;
  sharedLabel: string;
  ariaLabel?: string;
  burst?: number;
}) {
  const options: { id: ItemOwner; label: string }[] = [
    { id: "self", label: selfLabel },
    { id: "partner", label: partnerLabel },
    { id: "shared", label: sharedLabel },
  ];
  return (
    <Group label="归属" icon={choiceIcon(Heart)} ariaLabel={ariaLabel}>
      <div className="choice-owners">
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              style={
                active
                  ? {
                      backgroundColor: "var(--owner-theme)",
                      color: "#fff",
                    }
                  : undefined
              }
              onClick={() => onChange(opt.id)}
            >
              {ownerIcon(opt.id)}
              <span>{opt.label}</span>
              {opt.id === "shared" && burst > 0 ? (
                <span
                  key={burst}
                  className="owner-heart-burst pointer-events-none absolute inset-0"
                  aria-hidden
                >
                  <span className="owner-heart owner-heart-a">♥</span>
                  <span className="owner-heart owner-heart-b">♥</span>
                  <span className="owner-heart owner-heart-c">♥</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </Group>
  );
}

export function WorkKindChoices({
  value,
  onChange,
}: {
  value: WorkKind;
  onChange: (kind: WorkKind) => void;
}) {
  return (
    <ChoiceTiles
      label="工作类型"
      icon={choiceIcon(Briefcase)}
      columns={4}
      value={value}
      options={WORK_KIND_OPTIONS.map((opt) => ({
        id: opt.id,
        label: opt.label,
        icon: workKindIcon(opt.id),
      }))}
      onChange={onChange}
    />
  );
}

export function CallChannelChoices({
  value,
  onChange,
}: {
  value: CallChannel;
  onChange: (channel: CallChannel) => void;
}) {
  return (
    <ChoiceTiles
      label="通话渠道"
      icon={choiceIcon(Phone)}
      columns={4}
      value={value}
      options={CALL_CHANNEL_OPTIONS.map((opt) => ({
        id: opt.id,
        label: opt.label,
        icon: callChannelIcon(opt.id),
      }))}
      onChange={onChange}
    />
  );
}
