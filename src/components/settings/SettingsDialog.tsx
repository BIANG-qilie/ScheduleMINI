import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Eye, EyeOff, Upload } from "lucide-react";
import { AboutSection } from "@/components/UpdatePrompt";
import { CallAllowlistEditor } from "@/components/CallAllowlistEditor";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  ADDRESS_MAX,
  APP_DISPLAY_NAME,
  calledByPartner,
  pairBanner,
  SCHEDULE_TAG_OPTIONS,
  formatTagLabel,
  type AppConfig,
  type CoupleIdentity,
  type ReminderMinutes,
  type ScheduleTag,
  type WidgetMode,
} from "@/lib/config";
import type { DayLabel } from "@/lib/holidays";
import { TAG_BAR } from "@/lib/schedule-style";
import { resolveRelayBaseUrl } from "@/lib/sync/relay";
import type { TagLabelOverrides } from "@/lib/tag-label-overrides";
import { cn } from "@/lib/utils";
import { SETTINGS_GROUPS, settingsGroupLabel, type SettingsGroupId } from "./groups";

export type { SettingsGroupId };

type Hold = null | "import" | "export" | "join" | "device";

type CouplePatch = Partial<
  Pick<
    CoupleIdentity,
    "selfName" | "selfColor" | "partnerName" | "partnerColor" | "addressForThem"
  >
>;

export type SettingsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  narrow: boolean;
  focus: SettingsGroupId | null;
  navToken: number;
  config: AppConfig;
  busy: boolean;
  syncHint: boolean;
  hold: Hold;
  joinCode: string;
  onJoinCode: (value: string) => void;
  deviceJoinCode: string;
  onDeviceJoinCode: (value: string) => void;
  deviceSyncCode: string | null;
  syncStatus: string | null;
  todayLabel: DayLabel;
  tagLabelOverrides: TagLabelOverrides;
  onTagLabel: (id: ScheduleTag, value: string) => void;
  onSoloMode: (value: boolean) => void;
  onSyncNow: () => void;
  onCouple: (patch: CouplePatch) => void;
  onRelay: (url: string) => void;
  onUnpair: () => void;
  onCreateInvite: () => void;
  onJoin: () => void;
  onCopyDeviceCode: () => void;
  onStopSync: () => void;
  onJoinDevice: () => void;
  onHolidays: (value: boolean) => void;
  onWidgetMode: (mode: WidgetMode) => void;
  onAutostart: (value: boolean) => void;
  onReminders: (value: boolean) => void;
  onReminderMinutes: (minutes: ReminderMinutes) => void;
  onOpacity: (value: number) => void;
  onGridHours: (start: number, end: number) => void;
  onToggleWidget: () => void;
  onExport: () => void;
  onImport: () => void;
  onOpenBlocklist: () => void;
};

function confirmUnpair(onUnpair: () => void) {
  if (window.confirm("解除后将移除对方日程，多端同步保留。确定？")) onUnpair();
}

function confirmStopSync(onStopSync: () => void) {
  if (window.confirm("将停止多端与对方同步，本机日程保留。确定？")) onStopSync();
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { open, narrow, focus, navToken } = props;
  const [group, setGroup] = useState<SettingsGroupId | null>(focus);

  useEffect(() => {
    setGroup(focus);
  }, [focus, navToken]);

  const active: SettingsGroupId | null = narrow ? group : (group ?? "us");
  const inSubpage = narrow && active != null;

  return (
    <Dialog
      open={open}
      onOpenChange={props.onOpenChange}
      title="设置"
      eyebrow={inSubpage ? undefined : "偏好"}
      heading={inSubpage && active ? settingsGroupLabel(active) : "设置"}
      headingClassName={
        inSubpage
          ? undefined
          : narrow
            ? "font-sans text-[28px] font-bold tracking-[-0.01em]"
            : "font-sans text-[22px] font-bold tracking-[-0.02em]"
      }
      centerHeading={inSubpage}
      leading={
        inSubpage ? (
          <button
            type="button"
            className="settings-back"
            aria-label="返回设置"
            onClick={() => setGroup(null)}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
            设置
          </button>
        ) : undefined
      }
      accessory={
        inSubpage ? undefined : <span className="settings-badge">{APP_DISPLAY_NAME}</span>
      }
      flush
      className={cn(
        "settings-shell",
        narrow ? "phone-sheet sm:max-w-none" : "sm:h-[min(960px,90vh)] sm:max-w-[1080px]",
      )}
    >
      <div className={cn("settings-layout", narrow && "is-phone")}>
        {narrow ? (
          active == null ? (
            <PhoneIndex onOpen={setGroup} />
          ) : (
            <GroupPanel group={active} {...props} />
          )
        ) : (
          <>
            <aside className="settings-side">
              <div role="tablist" aria-label="设置分组" className="settings-nav">
                {SETTINGS_GROUPS.map((item) => {
                  const selected = item.id === active;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-label={item.label}
                      aria-selected={selected}
                      onClick={() => setGroup(item.id)}
                    >
                      <span className="settings-nav-label">{item.label}</span>
                      <span className="settings-nav-hint">{item.deskHint}</span>
                    </button>
                  );
                })}
              </div>
            </aside>
            <div className="settings-main" role="tabpanel">
              {active ? <GroupPanel group={active} {...props} /> : null}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function PhoneIndex({ onOpen }: { onOpen: (id: SettingsGroupId) => void }) {
  return (
    <nav className="settings-group-list settings-fixed" aria-label="设置分组">
      {SETTINGS_GROUPS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className="settings-group-btn"
            aria-label={item.label}
            onClick={() => onOpen(item.id)}
          >
            <span className="settings-ico" aria-hidden>
              <Icon className="h-4 w-4" />
            </span>
            <span className="settings-group-copy">
              <span className="settings-group-label">{item.label}</span>
              <span className="settings-group-hint">{item.phoneHint}</span>
            </span>
            <ChevronRight className="settings-chev h-5 w-5" aria-hidden />
          </button>
        );
      })}
    </nav>
  );
}

function GroupPanel({ group, ...props }: SettingsDialogProps & { group: SettingsGroupId }) {
  if (group === "us") return <UsPanel {...props} />;
  if (group === "sync") return <SyncPanel {...props} />;
  if (group === "display") return <DisplayPanel {...props} />;
  if (group === "remind") return <RemindPanel {...props} />;
  if (group === "privacy") return <PrivacyPanel {...props} />;
  return <BackupPanel {...props} />;
}

function UsPanel({ narrow, config, onSoloMode, onCouple }: SettingsDialogProps) {
  return (
    <div className={stackClass(narrow)}>
      <section className="settings-card settings-fixed">
        <div className="settings-row">
          <Label htmlFor="solo-mode">单人模式</Label>
          <Switch
            id="solo-mode"
            checked={config.soloMode}
            onCheckedChange={(value) => onSoloMode(value)}
          />
        </div>
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="settings-card settings-fixed">
          <Label htmlFor="self-name">我的名字</Label>
          <div className="mt-2 flex gap-2">
            <Input
              id="self-name"
              value={config.couple.selfName}
              onChange={(event) => onCouple({ selfName: event.target.value || "我" })}
            />
            <input
              type="color"
              aria-label="我的颜色"
              value={config.couple.selfColor}
              className="h-9 w-12 shrink-0 cursor-pointer rounded-xl border border-[var(--color-line)] bg-transparent"
              onChange={(event) => onCouple({ selfColor: event.target.value })}
            />
          </div>
          {calledByPartner(config.couple) ? (
            <p className="settings-hint mt-2 truncate">称你 {calledByPartner(config.couple)}</p>
          ) : null}
        </section>
        <section className="settings-card settings-fixed">
          <Label htmlFor="partner-name">称呼</Label>
          <div className="mt-2 flex gap-2">
            <Input
              id="partner-name"
              maxLength={ADDRESS_MAX}
              value={config.couple.addressForThem}
              placeholder={config.couple.partnerName}
              onChange={(event) => onCouple({ addressForThem: event.target.value })}
            />
            <input
              type="color"
              aria-label="对方颜色"
              value={config.couple.partnerColor}
              className="h-9 w-12 shrink-0 cursor-pointer rounded-xl border border-[var(--color-line)] bg-transparent"
              onChange={(event) => onCouple({ partnerColor: event.target.value })}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

function SyncPanel(props: SettingsDialogProps) {
  const { narrow, config, busy, syncHint, syncStatus } = props;
  const invite = config.couple.inviteCode ?? null;
  const paired = pairBanner(config.couple);
  const resolved = resolveRelayBaseUrl(config.syncRelayUrl);

  return (
    <div className={stackClass(narrow)}>
      {invite ? (
        <Button
          type="button"
          className={cn("settings-primary", narrow && "settings-block")}
          disabled={busy || syncHint}
          aria-busy={syncHint || undefined}
          onClick={props.onSyncNow}
        >
          {syncHint ? "同步中…" : "立即同步"}
        </Button>
      ) : null}

      {narrow ? (
        <>
          <label htmlFor="sync-relay-url" className="settings-sec">
            同步中继
          </label>
          <div className="settings-inset settings-fixed">
            <div className="settings-li">
              <textarea
                id="sync-relay-url"
                rows={2}
                className="settings-textarea"
                placeholder={resolveRelayBaseUrl(null)}
                value={config.syncRelayUrl}
                onChange={(event) => props.onRelay(event.target.value)}
              />
              <button type="button" className="settings-link" onClick={() => props.onRelay("")}>
                恢复默认
              </button>
            </div>
            <p className="settings-hint px-3.5 py-2">{resolved}</p>
          </div>
        </>
      ) : (
        <section className="settings-card settings-fixed">
          <Label htmlFor="sync-relay-url">同步中继</Label>
          <textarea
            id="sync-relay-url"
            rows={2}
            className="settings-textarea mt-2"
            placeholder={resolveRelayBaseUrl(null)}
            value={config.syncRelayUrl}
            onChange={(event) => props.onRelay(event.target.value)}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="settings-hint">{resolved}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => props.onRelay("")}>
              恢复默认
            </Button>
          </div>
        </section>
      )}
      {narrow ? (
        <h3 className="settings-sec">邀请对方</h3>
      ) : null}
      <section
        className={cn(narrow ? "settings-inset settings-fixed" : "settings-card settings-fixed")}
      >
        {narrow ? null : <h3>邀请对方</h3>}
        {paired ? (
          <p className={cn("text-sm", narrow && "settings-li")}>
            {paired}
            {invite ? ` · ${invite}` : ""}
          </p>
        ) : (
          <InviteForm {...props} invite={invite} />
        )}
      </section>

      {narrow ? <h3 className="settings-sec">多端同步</h3> : null}
      <section
        data-settings-section="devices"
        className={cn(narrow ? "settings-inset settings-fixed" : "settings-card settings-fixed")}
      >
        {narrow ? null : <h3>多端同步</h3>}
        <DeviceSync {...props} invite={invite} />
      </section>

      <div data-settings-section="unpair" className={cn(narrow && "settings-inset settings-fixed")}>
        {narrow ? (
          <button
            type="button"
            className="settings-row-btn settings-danger-text"
            onClick={() => confirmUnpair(props.onUnpair)}
          >
            解除配对
          </button>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="settings-soft-danger"
            onClick={() => confirmUnpair(props.onUnpair)}
          >
            解除配对
          </Button>
        )}
      </div>

      {syncStatus ? (
        <p
          role="status"
          className={cn(
            "settings-hint px-1",
            syncStatus.startsWith("同步失败") && "text-[var(--color-danger)]",
          )}
        >
          {syncStatus}
        </p>
      ) : null}
    </div>
  );
}

function InviteForm({
  narrow,
  busy,
  hold,
  joinCode,
  onJoinCode,
  onCreateInvite,
  onJoin,
  invite,
}: SettingsDialogProps & { invite: string | null }) {
  const label = invite ? "重新生成邀请码" : "生成邀请码";
  if (narrow) {
    return (
      <>
        {invite ? (
          <div className="settings-li">
            <span>邀请码</span>
            <span className="settings-li-value settings-mono">{invite}</span>
          </div>
        ) : null}
        <button
          type="button"
          className="settings-row-btn settings-accent-text"
          disabled={busy}
          onClick={onCreateInvite}
        >
          {label}
        </button>
        <div className="settings-li">
          <Input
            className="settings-plain-input"
            placeholder="输入对方的邀请码"
            value={joinCode}
            onChange={(event) => onJoinCode(event.target.value)}
          />
          <button
            type="button"
            className="settings-link"
            disabled={busy || !joinCode.trim()}
            aria-busy={hold === "join" || undefined}
            onClick={onJoin}
          >
            {hold === "join" ? "加入中…" : "加入"}
          </button>
        </div>
      </>
    );
  }
  return (
    <div className="space-y-3">
      {invite ? (
        <p className="text-sm">
          邀请码 <span className="settings-mono">{invite}</span>
        </p>
      ) : null}
      <Button type="button" className="settings-primary" disabled={busy} onClick={onCreateInvite}>
        {label}
      </Button>
      <div className="flex min-w-0 gap-2">
        <Input
          placeholder="输入对方的邀请码"
          value={joinCode}
          onChange={(event) => onJoinCode(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={busy || !joinCode.trim()}
          aria-busy={hold === "join" || undefined}
          onClick={onJoin}
        >
          {hold === "join" ? "加入中…" : "加入"}
        </Button>
      </div>
    </div>
  );
}

function DeviceSync({
  narrow,
  busy,
  hold,
  invite,
  deviceJoinCode,
  onDeviceJoinCode,
  deviceSyncCode,
  onCopyDeviceCode,
  onStopSync,
  onJoinDevice,
}: SettingsDialogProps & { invite: string | null }) {
  if (narrow) {
    return (
      <>
        <button
          type="button"
          className="settings-row-btn"
          disabled={busy}
          onClick={onCopyDeviceCode}
        >
          <span>复制设备同步码</span>
          <ChevronRight className="settings-chev h-5 w-5" aria-hidden />
        </button>
        {deviceSyncCode ? (
          <p className="settings-hint settings-mono break-all px-3.5 py-2">{deviceSyncCode}</p>
        ) : null}
        <div className="settings-li">
          <Input
            className="settings-plain-input font-mono text-xs"
            placeholder="粘贴设备同步码"
            value={deviceJoinCode}
            onChange={(event) => onDeviceJoinCode(event.target.value)}
          />
          <button
            type="button"
            className="settings-link"
            disabled={busy || !deviceJoinCode.trim()}
            aria-busy={hold === "device" || undefined}
            onClick={onJoinDevice}
          >
            {hold === "device" ? "接入中…" : "在此设备接入"}
          </button>
        </div>
        {invite ? (
          <button
            type="button"
            className="settings-row-btn settings-danger-text"
            disabled={busy}
            onClick={() => confirmStopSync(onStopSync)}
          >
            停止同步
          </button>
        ) : null}
      </>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCopyDeviceCode}>
          复制设备同步码
        </Button>
        {invite ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="settings-soft-danger"
            disabled={busy}
            onClick={() => confirmStopSync(onStopSync)}
          >
            停止同步
          </Button>
        ) : null}
      </div>
      {deviceSyncCode ? (
        <p className="settings-hint settings-mono break-all">{deviceSyncCode}</p>
      ) : null}
      <div className="flex min-w-0 gap-2">
        <Input
          className="font-mono text-xs"
          placeholder="粘贴设备同步码"
          value={deviceJoinCode}
          onChange={(event) => onDeviceJoinCode(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={busy || !deviceJoinCode.trim()}
          aria-busy={hold === "device" || undefined}
          onClick={onJoinDevice}
        >
          {hold === "device" ? "接入中…" : "在此设备接入"}
        </Button>
      </div>
    </div>
  );
}

function DisplayPanel({
  narrow,
  config,
  todayLabel,
  tagLabelOverrides,
  onHolidays,
  onWidgetMode,
  onAutostart,
  onOpacity,
  onGridHours,
  onToggleWidget,
  onTagLabel,
  busy,
}: SettingsDialogProps) {
  return (
    <div className={stackClass(narrow)}>
      <section className="settings-card settings-fixed">
        <div className="settings-row">
          <div>
            <Label htmlFor="show-holidays">显示中国大陆节假日</Label>
            {todayLabel.kind !== "none" ? (
              <p className="settings-hint">今日：{todayLabel.name}</p>
            ) : null}
          </div>
          <Switch
            id="show-holidays"
            checked={config.showHolidays}
            onCheckedChange={(value) => onHolidays(value)}
          />
        </div>
        {narrow ? null : (
          <>
            <div className="settings-row">
              <Label htmlFor="widget-focus">悬浮窗聚焦当前</Label>
              <Switch
                id="widget-focus"
                checked={config.widgetMode === "current"}
                onCheckedChange={(value) => onWidgetMode(value ? "current" : "full")}
              />
            </div>
            <div className="settings-row">
              <Label htmlFor="autostart">开机自启</Label>
              <Switch
                id="autostart"
                checked={config.autostart}
                onCheckedChange={(value) => onAutostart(value)}
              />
            </div>
            <div className="settings-row">
              <Label htmlFor="widget-opacity">悬浮窗透明度</Label>
              <input
                id="widget-opacity"
                type="range"
                min={40}
                max={100}
                step={1}
                value={Math.round(config.widgetOpacity * 100)}
                className="settings-range"
                onChange={(event) => onOpacity(Number(event.target.value) / 100)}
              />
              <span className="settings-mono text-xs text-[var(--color-ink-muted)]">
                {Math.round(config.widgetOpacity * 100)}%
              </span>
            </div>
          </>
        )}
        <div className="settings-hours">
          <Label>周视图时段</Label>
          <select
            className="settings-select"
            value={config.gridStartHour}
            onChange={(event) => onGridHours(Number(event.target.value), config.gridEndHour)}
          >
            {Array.from({ length: 13 }, (_, hour) => hour).map((hour) => (
              <option key={`s-${hour}`} value={hour}>
                {String(hour).padStart(2, "0")}:00
              </option>
            ))}
          </select>
          <span className="settings-hint">至</span>
          <select
            className="settings-select"
            value={config.gridEndHour}
            onChange={(event) => onGridHours(config.gridStartHour, Number(event.target.value))}
          >
            {Array.from({ length: 24 }, (_, hour) => hour).map((hour) => {
              const nextDay = hour <= config.gridStartHour;
              return (
                <option key={`e-${hour}`} value={hour}>
                  {nextDay ? "次日 " : ""}
                  {String(hour).padStart(2, "0")}:00
                </option>
              );
            })}
          </select>
        </div>
        {narrow ? null : (
          <div className="mt-3">
            <Button
              type="button"
              variant={config.widgetVisible ? "outline" : "default"}
              className={config.widgetVisible ? undefined : "settings-primary"}
              disabled={busy}
              onClick={onToggleWidget}
            >
              {config.widgetVisible ? (
                <>
                  <EyeOff className="h-4 w-4" />
                  关闭悬浮窗
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4" />
                  打开悬浮窗
                </>
              )}
            </Button>
          </div>
        )}
      </section>
      <section className="settings-card settings-fixed">
        <h3>日程标签</h3>
        <ul>
          {SCHEDULE_TAG_OPTIONS.map((opt) => (
            <li key={opt.id} className="settings-tag">
              <span
                className="settings-dot"
                style={{ backgroundColor: TAG_BAR[opt.id] }}
                aria-hidden
              />
              <Input
                value={tagLabelOverrides[opt.id] ?? formatTagLabel(opt.id, {})}
                aria-label={`${formatTagLabel(opt.id, {})}显示名`}
                onChange={(event) => onTagLabel(opt.id, event.target.value)}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function RemindPanel({ narrow, config, onReminders, onReminderMinutes }: SettingsDialogProps) {
  return (
    <div className={stackClass(narrow)}>
      <section className="settings-card settings-fixed">
        <div className="settings-row">
          <div>
            <Label htmlFor="reminders">开始前提醒</Label>
            <p className="settings-hint">提前 {config.reminderMinutesBefore} 分钟</p>
          </div>
          <Switch
            id="reminders"
            checked={config.remindersEnabled}
            onCheckedChange={(value) => onReminders(value)}
          />
        </div>
        {config.remindersEnabled ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {([5, 10, 15] as ReminderMinutes[]).map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={cn(
                  "settings-chip",
                  config.reminderMinutesBefore === minutes && "is-on",
                )}
                onClick={() => onReminderMinutes(minutes)}
              >
                {minutes} 分钟
              </button>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function PrivacyPanel({ narrow, onOpenBlocklist }: SettingsDialogProps) {
  return (
    <div className={stackClass(narrow)}>
      <CallAllowlistEditor refreshKey />
      <button type="button" className="settings-linkrow settings-fixed" onClick={onOpenBlocklist}>
        应用黑名单
        <ChevronRight className="settings-chev h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function BackupPanel({ narrow, busy, hold, onExport, onImport }: SettingsDialogProps) {
  return (
    <div className={stackClass(narrow)}>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-busy={hold === "export" || undefined}
          onClick={onExport}
        >
          <Download className="h-4 w-4" />
          {hold === "export" ? "导出中…" : "导出 JSON"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-busy={hold === "import" || undefined}
          onClick={onImport}
        >
          <Upload className="h-4 w-4" />
          {hold === "import" ? "导入中…" : "导入 JSON"}
        </Button>
      </div>
      <AboutSection />
    </div>
  );
}

function stackClass(narrow: boolean) {
  return cn(
    "settings-fixed",
    narrow ? "settings-phone-stack" : "settings-stack",
  );
}
