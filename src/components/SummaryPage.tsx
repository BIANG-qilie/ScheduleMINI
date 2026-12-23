import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  SCHEDULE_TAG_OPTIONS,
  formatTagLabel,
  partnerFacingName,
  type AppConfig,
  type ScheduleTag,
} from "@/lib/config";
import { dayLabel } from "@/lib/day-memory";
import { ensureHolidayData, onHolidayData } from "@/lib/holidays";
import {
  SUMMARY_VIEW_LABEL,
  SUMMARY_VIEWS,
  computeSummary,
  formatCountHours,
  formatHoursLabel,
  formatReportHours,
  hidesPartner,
  personOptions,
  type SummaryPerson,
  type SummaryQuery,
  type SummaryRangeKind,
  type SummaryView,
} from "@/lib/summary";
import { cn } from "@/lib/utils";

const RANGE_OPTIONS: { id: SummaryRangeKind; label: string }[] = [
  { id: "week", label: "本周" },
  { id: "month", label: "本月" },
  { id: "all", label: "全部" },
];

function hoursText(minutes: number) {
  return formatHoursLabel(minutes);
}

function countText(count: number) {
  return `${count} 次`;
}

function daysText(count: number) {
  return `${count} 天`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="summary-row">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="summary-card">{children}</div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 text-[0.95rem] text-[var(--color-ink)]">{title}</h3>
      {children}
    </section>
  );
}

function Dropdown<T extends string>({
  label,
  value,
  options,
  open,
  onOpen,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.id === value)?.label ?? value;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, onOpen]);
  return (
    <div className="summary-drop" ref={root}>
      <p className="summary-drop-label">{label}</p>
      <button
        type="button"
        className={cn("summary-drop-btn", open && "summary-drop-btn-open")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => onOpen(!open)}
      >
        <span>{current}</span>
        <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={1.8} />
      </button>
      {open ? (
        <ul className="summary-menu" role="listbox" aria-label={label}>
          {options.map((option) => {
            const selected = option.id === value;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={cn("summary-menu-item", selected && "summary-menu-item-on")}
                  onClick={() => {
                    onChange(option.id);
                    onOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {selected ? <Check className="h-4 w-4" strokeWidth={2} /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function personTitle(person: SummaryPerson, config: AppConfig) {
  if (person === "self") return "我";
  if (person === "partner") return partnerFacingName(config.couple);
  if (person === "shared") return "共同";
  return "";
}

export function SummaryPage({
  config,
  onBack,
}: {
  config: AppConfig;
  onBack: () => void;
}) {
  const [range, setRange] = useState<SummaryRangeKind>("week");
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<SummaryView>("overview");
  const [person, setPerson] = useState<SummaryPerson>("all");
  const [tag, setTag] = useState<ScheduleTag | "all">("all");
  const [openMenu, setOpenMenu] = useState<"view" | "person" | "tag" | null>(null);
  const [holidayTick, setHolidayTick] = useState(0);
  const now = useMemo(() => new Date(), [range, offset, view, person, tag, holidayTick, config]);

  useEffect(() => {
    void ensureHolidayData().then(() => setHolidayTick((tick) => tick + 1));
    return onHolidayData(() => setHolidayTick((tick) => tick + 1));
  }, []);

  const people = personOptions(config);
  useEffect(() => {
    if (!people.some((option) => option.id === person)) setPerson("all");
  }, [people, person]);

  const query: SummaryQuery = { view, person, tag, range, offset, now };
  const result = useMemo(() => {
    try {
      return { ok: true as const, data: computeSummary(config, query) };
    } catch (error) {
      return {
        ok: false as const,
        message: error instanceof Error ? error.message : "配置内容无效",
      };
    }
  }, [config, view, person, tag, range, offset, now]);

  const tagOptions = [
    { id: "all" as const, label: "全部标签" },
    ...SCHEDULE_TAG_OPTIONS.map((option) => ({
      id: option.id,
      label: formatTagLabel(option.id),
    })),
  ];

  const heading = (() => {
    if (view === "overview") return "总览";
    if (view === "category" && tag !== "all") {
      const who = personTitle(person, config);
      const tagLabel = formatTagLabel(tag);
      return who ? `${who}的${tagLabel}` : tagLabel;
    }
    return SUMMARY_VIEW_LABEL[view];
  })();

  return (
    <div className="tools-page summary-page">
      <div className="mb-5 flex items-center gap-2">
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1 font-display text-[1.7rem] leading-none text-[var(--color-ink)]"
          onClick={onBack}
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={1.6} />
          汇总总结
        </button>
      </div>

      <div className="summary-range">
        {RANGE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={cn("summary-chip", range === option.id && "summary-chip-on")}
            onClick={() => {
              setRange(option.id);
              setOffset(0);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>

      {range !== "all" && result.ok ? (
        <div className="summary-pager">
          <button
            type="button"
            className="summary-pager-btn"
            aria-label="上一段"
            onClick={() => setOffset((value) => value - 1)}
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.6} />
          </button>
          <p>{result.data.span.label}</p>
          <button
            type="button"
            className="summary-pager-btn"
            aria-label="下一段"
            onClick={() => setOffset((value) => value + 1)}
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.6} />
          </button>
        </div>
      ) : null}

      <div className="summary-filters">
        <Dropdown
          label="视角"
          value={view}
          options={SUMMARY_VIEWS.map((id) => ({ id, label: SUMMARY_VIEW_LABEL[id] }))}
          open={openMenu === "view"}
          onOpen={(open) => setOpenMenu(open ? "view" : null)}
          onChange={setView}
        />
        <Dropdown
          label="人"
          value={person}
          options={people}
          open={openMenu === "person"}
          onOpen={(open) => setOpenMenu(open ? "person" : null)}
          onChange={setPerson}
        />
        <Dropdown
          label="标签"
          value={tag}
          options={tagOptions}
          open={openMenu === "tag"}
          onOpen={(open) => setOpenMenu(open ? "tag" : null)}
          onChange={setTag}
        />
      </div>

      {!result.ok ? (
        <p className="mt-6 text-sm text-[var(--color-danger)]">{result.message}</p>
      ) : (
        <div className="mt-5">
          <h3 className="mb-2 text-[0.95rem]">{heading}</h3>
          {result.data.overview ? <OverviewBody stats={result.data.overview} range={range} /> : null}
          {result.data.category ? <CategoryBody stats={result.data.category} /> : null}
          {result.data.compare ? (
            <CompareBody stats={result.data.compare} hidePartner={hidesPartner(config)} />
          ) : null}
          {result.data.together ? <TogetherBody stats={result.data.together} /> : null}
          {result.data.time ? <TimeBody stats={result.data.time} /> : null}
          {result.data.pending ? <PendingBody stats={result.data.pending} /> : null}
          {result.data.beyond ? (
            <BeyondBody stats={result.data.beyond} hidePartner={hidesPartner(config)} />
          ) : null}
        </div>
      )}
    </div>
  );
}

function OverviewBody({
  stats,
  range,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["overview"]>;
  range: SummaryRangeKind;
}) {
  return (
    <Card>
      <Row label="已发生日程" value={countText(stats.happenedCount)} />
      <Row label="总时长" value={hoursText(stats.totalMinutes)} />
      <Row label="有记录" value={daysText(stats.recordedDays)} />
      <Row label="日均时长" value={hoursText(stats.dailyAverageMinutes)} />
      {range !== "all" && stats.deltaLabel ? (
        <Row label={range === "week" ? "比上周" : "比上月"} value={stats.deltaLabel} />
      ) : null}
      <Row label="跳过 / 取消" value={countText(stats.skipCancelCount)} />
      <Row label="还没到的日程" value={countText(stats.upcomingCount)} />
    </Card>
  );
}

function CategoryBody({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["category"]>;
}) {
  if (stats.mode === "all") {
    return (
      <>
        <Section title="按标签">
          <Card>
            {stats.tags.map((row) => (
              <Row
                key={row.tag}
                label={row.label}
                value={`${row.count} 次 · ${formatReportHours(row.minutes)} 小时 ${row.percent}%`}
              />
            ))}
          </Card>
        </Section>
        <Section title="最常出现">
          <Card>
            {stats.titles.length === 0 ? (
              <Row label="还没有" value="0 次" />
            ) : (
              stats.titles.map((row) => (
                <Row key={row.title} label={row.title} value={formatCountHours(row.count, row.minutes)} />
              ))
            )}
          </Card>
        </Section>
        <Section title="单次时长">
          <Card>
            <Row
              label="最长一次"
              value={stats.longest ? `${stats.longest.title} · ${hoursText(stats.longest.minutes)}` : "0"}
            />
            <Row
              label="最短一次"
              value={stats.shortest ? `${stats.shortest.title} · ${hoursText(stats.shortest.minutes)}` : "0"}
            />
          </Card>
        </Section>
      </>
    );
  }

  return (
    <>
      <Card>
        <Row label="已发生日程" value={formatCountHours(stats.count, stats.minutes)} />
        <Row label="平均单次" value={hoursText(stats.averageMinutes)} />
        <Row
          label="最长一次"
          value={stats.longest ? hoursText(stats.longest.minutes) : "0"}
        />
        <Row
          label="最短一次"
          value={stats.shortest ? hoursText(stats.shortest.minutes) : "0"}
        />
        <Row
          label="最常出现"
          value={
            stats.titles[0]
              ? `${stats.titles[0].title} · ${stats.titles[0].count} 次`
              : "0"
          }
        />
      </Card>
      {stats.workKinds ? (
        <Section title="按类型">
          <Card>
            {stats.workKinds.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
            <Row label="换课 / 代课" value={countText(stats.courseSwapCount ?? 0)} />
            <Row label="平均一节课" value={hoursText(stats.classAverageMinutes ?? 0)} />
          </Card>
        </Section>
      ) : null}
      {stats.classSubjects && stats.classSubjects.length > 0 ? (
        <Section title="上课">
          <Card>
            {stats.classSubjects.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
      {stats.tutoringTargets && stats.tutoringTargets.length > 0 ? (
        <Section title="带读">
          <Card>
            {stats.tutoringTargets.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
      {stats.codingProjects && stats.codingProjects.length > 0 ? (
        <Section title="编程">
          <Card>
            {stats.codingProjects.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
      {stats.commutePlaces ? (
        <Section title="去过的地方">
          <Card>
            {stats.commutePlaces.length === 0 ? (
              <Row label="还没有" value="0" />
            ) : (
              stats.commutePlaces.map((row) => (
                <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
              ))
            )}
          </Card>
        </Section>
      ) : null}
      {stats.commuteRoutes ? (
        <Section title="路线">
          <Card>
            {stats.commuteRoutes.length === 0 ? (
              <Row label="还没有" value="0" />
            ) : (
              stats.commuteRoutes.map((row) => (
                <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
              ))
            )}
          </Card>
        </Section>
      ) : null}
      {stats.callChannels ? (
        <Section title="按渠道">
          <Card>
            {stats.callChannels.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
      {stats.gamePlatforms ? (
        <Section title="按平台">
          <Card>
            {stats.gamePlatforms.map((row) => (
              <Row
                key={row.key}
                label={row.label}
                value={row.count === 0 ? "0 次" : formatCountHours(row.count, row.minutes)}
              />
            ))}
          </Card>
        </Section>
      ) : null}
      {stats.tag !== "work" && stats.tag !== "commute" && stats.tag !== "call" && stats.tag !== "game" ? (
        <>
          <Section title="最常出现">
            <Card>
              {stats.titles.length === 0 ? (
                <Row label="还没有" value="0 次" />
              ) : (
                stats.titles.map((row) => (
                  <Row key={row.title} label={row.title} value={formatCountHours(row.count, row.minutes)} />
                ))
              )}
            </Card>
          </Section>
          <Section title="时长分布">
            <Card>
              {stats.durationBuckets.map((row) => (
                <Row key={row.key} label={row.label} value={countText(row.count)} />
              ))}
            </Card>
          </Section>
        </>
      ) : null}
    </>
  );
}

function CompareBody({
  stats,
  hidePartner,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["compare"]>;
  hidePartner: boolean;
}) {
  const busier =
    stats.busier === "self" ? "我更多" : stats.busier === "partner" ? "对方更多" : stats.busier === "tie" ? "一样多" : null;
  return (
    <>
      <Card>
        <Row label="我" value={formatCountHours(stats.self.count, stats.self.minutes)} />
        {!hidePartner && stats.partner ? (
          <Row label="对方" value={formatCountHours(stats.partner.count, stats.partner.minutes)} />
        ) : null}
        <Row label="共同" value={formatCountHours(stats.shared.count, stats.shared.minutes)} />
        {busier ? <Row label="谁更多" value={busier} /> : null}
        {!hidePartner ? <Row label="同时各忙各的" value={hoursText(stats.apartMinutes)} /> : null}
        <Row label="两人都空着" value={hoursText(stats.emptyMinutes)} />
        <Row
          label="我的重叠"
          value={`${stats.selfOverlap.count} 次 · ${hoursText(stats.selfOverlap.minutes)}`}
        />
        {!hidePartner && stats.partnerOverlap ? (
          <Row
            label="对方重叠"
            value={`${stats.partnerOverlap.count} 次 · ${hoursText(stats.partnerOverlap.minutes)}`}
          />
        ) : null}
      </Card>
      {stats.self.byTag.length > 0 ? (
        <Section title="我的标签">
          <Card>
            {stats.self.byTag.map((row) => (
              <Row key={row.tag} label={row.label} value={hoursText(row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
      {!hidePartner && stats.partner && stats.partner.byTag.length > 0 ? (
        <Section title="对方的标签">
          <Card>
            {stats.partner.byTag.map((row) => (
              <Row key={row.tag} label={row.label} value={hoursText(row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
    </>
  );
}

function TogetherBody({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["together"]>;
}) {
  return (
    <>
      <Card>
        <Row label="共处" value={countText(stats.count)} />
        <Row label="总时长" value={hoursText(stats.totalMinutes)} />
        <Row label="平均一次" value={hoursText(stats.averageMinutes)} />
        <Row label="最长一次" value={hoursText(stats.longestMinutes)} />
        <Row label="暂停" value={`${stats.pauseCount} 次 · ${hoursText(stats.pauseMinutes)}`} />
        <Row label="有分割点" value={countText(stats.segmentedCount)} />
        <Row label="分段" value={`${stats.segmentCount} 段`} />
        <Row
          label="间隔"
          value={
            stats.averageGapDays == null
              ? "0 天"
              : `${Number.isInteger(stats.averageGapDays) ? stats.averageGapDays : stats.averageGapDays.toFixed(1)} 天`
          }
        />
        <Row label="连续共处" value={daysText(stats.streakDays)} />
        <Row label="最近一次" value={stats.lastDate ? dayLabel(stats.lastDate) : "0"} />
      </Card>
      {stats.segmentTexts.length > 0 ? (
        <Section title="分段内容">
          <Card>
            {stats.segmentTexts.map((row) => (
              <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
            ))}
          </Card>
        </Section>
      ) : null}
    </>
  );
}

function TimeBody({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["time"]>;
}) {
  return (
    <>
      <Section title="星期">
        <Card>
          {stats.weekdays.map((row) => (
            <Row key={row.weekday} label={row.label} value={formatCountHours(row.count, row.minutes)} />
          ))}
        </Card>
      </Section>
      <Section title="时段">
        <Card>
          {stats.dayparts.map((row) => (
            <Row key={row.key} label={row.label} value={formatCountHours(row.count, row.minutes)} />
          ))}
        </Card>
      </Section>
      <Card>
        <Row
          label="最长的一天"
          value={
            stats.longestDay
              ? `${dayLabel(stats.longestDay.date)} · ${hoursText(stats.longestDay.minutes)}`
              : "0"
          }
        />
        <Row label="跨过午夜" value={countText(stats.overnightCount)} />
        <Row
          label="跨多天"
          value={`${stats.multiDayCount} 条 · ${stats.multiDaySpanDays} 天`}
        />
        <Row label="周循环" value={`${stats.weeklyCount} 次 · ${stats.weeklyPercent}%`} />
        <Row label="仅一次" value={`${stats.onceCount} 次 · ${stats.oncePercent}%`} />
        <Row label="工作日" value={formatCountHours(stats.weekdayCount, stats.weekdayMinutes)} />
        <Row label="周末" value={formatCountHours(stats.weekendCount, stats.weekendMinutes)} />
        <Row label="法定假日" value={daysText(stats.holidayDays)} />
        <Row label="调休上班" value={daysText(stats.makeupWorkDays)} />
        <Row label="手动放假" value={daysText(stats.overrideOffDays)} />
        <Row label="手动上班" value={daysText(stats.overrideWorkDays)} />
      </Card>
    </>
  );
}

function PendingBody({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["pending"]>;
}) {
  return (
    <>
      <Card>
        <Row label="还没到" value={countText(stats.upcomingCount)} />
        <Row label="跳过" value={countText(stats.skippedCount)} />
        <Row label="放假免除" value={countText(stats.holidayOffCount)} />
        <Row label="停用" value={`${stats.disabledCount} 条`} />
      </Card>
      <Section title="按标签">
        <Card>
          {stats.byTag.map((row) => (
            <Row key={row.tag} label={row.label} value={countText(row.count)} />
          ))}
        </Card>
      </Section>
      {stats.upcoming.length > 0 ? (
        <Section title="未到明细">
          <Card>
            {stats.upcoming.map((row) => (
              <Row
                key={`${row.date}-${row.start}-${row.title}`}
                label={`${dayLabel(row.date)} ${row.start} ${row.title}`}
                value={row.label}
              />
            ))}
          </Card>
        </Section>
      ) : null}
    </>
  );
}

function BeyondBody({
  stats,
  hidePartner,
}: {
  stats: NonNullable<ReturnType<typeof computeSummary>["beyond"]>;
  hidePartner: boolean;
}) {
  return (
    <Card>
      <Row label="短记" value={daysText(stats.noteDays)} />
      <Row label="照片" value={`${stats.photoCount} 张`} />
      <Row label="纪念日" value={`${stats.anniversaryCount} 个`} />
      <Row label="倒数日" value={`${stats.countdownCount} 条`} />
      <Row label="写了备注" value={`${stats.notedItemCount} 条`} />
      <Row label="新增" value={countText(stats.created)} />
      <Row label="修改" value={countText(stats.updated)} />
      <Row label="删除" value={countText(stats.deleted)} />
      <Row label="跳过" value={countText(stats.skipped)} />
      <Row label="我的记录" value={countText(stats.byPerson.self)} />
      {!hidePartner ? <Row label="对方的记录" value={countText(stats.byPerson.partner)} /> : null}
    </Card>
  );
}
