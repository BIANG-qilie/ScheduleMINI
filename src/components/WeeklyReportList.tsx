import { useMemo } from "react";
import type { AppConfig } from "@/lib/config";
import {
  REPORT_SHARED_COLOR,
  earliestReportDay,
  formatReportHours,
  formatWeekRange,
  reportWeeks,
  summarizeWeek,
  weekBlurb,
} from "@/lib/weekly-report";
import "./weekly-report.css";

export function WeeklyReportList({
  config,
  layout,
  onClose,
  onOpenWeek,
}: {
  config: AppConfig;
  layout: "phone" | "desk";
  onClose: () => void;
  onOpenWeek: (weekId: string) => void;
}) {
  const cards = useMemo(() => {
    const weeks = reportWeeks(new Date(), earliestReportDay(config.items));
    return weeks.map((span, index) => {
      const facts = summarizeWeek(config.items, span, config.dayOverrides, config.gridStartHour);
      return {
        id: span.id,
        latest: index === 0,
        range: formatWeekRange(span),
        blurb: weekBlurb(facts),
        self: formatReportHours(facts.selfMinutes),
        partner: formatReportHours(facts.partnerMinutes),
        shared: formatReportHours(facts.sharedMinutes),
      };
    });
  }, [config.items, config.dayOverrides, config.gridStartHour]);
  const selfColor = config.couple.selfColor;
  const partnerColor = config.couple.partnerColor;

  return (
    <div className="report-list" role="dialog" aria-label="周报">
      <button type="button" className="report-list-scrim" aria-label="关闭" onClick={onClose} />
      <div className={layout === "phone" ? "report-list-sheet" : "report-list-panel"}>
        {layout === "phone" ? <div className="report-list-handle" /> : null}
        <div className="report-list-head">
          <h2 className="report-list-title">周报</h2>
          <p className="report-list-sub">按周一到周日</p>
        </div>
        <div className="report-week-list">
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              className={card.latest ? "report-week-card report-week-card-latest" : "report-week-card"}
              onClick={() => onOpenWeek(card.id)}
            >
              {card.latest ? <span className="report-week-badge">刚结束</span> : null}
              <p className="report-week-range">{card.range}</p>
              <p className="report-week-line">{card.blurb}</p>
              <p className="report-week-hours">
                <span>
                  <i style={{ background: selfColor }} />
                  我 <b>{card.self}h</b>
                </span>
                <span>
                  <i style={{ background: partnerColor }} />
                  对方 <b>{card.partner}h</b>
                </span>
                <span>
                  <i style={{ background: REPORT_SHARED_COLOR }} />
                  共同 <b>{card.shared}h</b>
                </span>
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
