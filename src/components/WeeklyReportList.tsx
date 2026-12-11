import { Clock } from "lucide-react";
import { REPORT_SHARED_COLOR } from "@/lib/weekly-report";
import { unlockWeeklyReportAudio } from "@/lib/weekly-report-audio";
import "./weekly-report.css";

export type WeeklyReportRow = {
  weekId: string;
  range: string;
  blurb: string;
  justEnded: boolean;
};

export function WeeklyReportList({
  rows,
  selfColor,
  partnerColor,
  error,
  layout,
  onClose,
  onOpenWeek,
}: {
  rows: readonly WeeklyReportRow[];
  selfColor: string;
  partnerColor: string;
  error: string | null;
  layout: "phone" | "desk";
  onClose: () => void;
  onOpenWeek: (weekId: string) => void;
}) {
  return (
    <div className="report-list" role="dialog" aria-label="周报">
      <button type="button" className="report-list-scrim" aria-label="关闭" onClick={onClose} />
      <div className={layout === "phone" ? "report-list-sheet" : "report-list-panel"}>
        {layout === "phone" ? <div className="report-list-handle" /> : null}
        <div className="report-list-head">
          <h2 className="report-list-title">周报</h2>
          <p className="report-list-sub">按周一到周日</p>
        </div>
        {error ? <p className="report-list-error">{error}</p> : null}
        <div className="report-week-list">
          {rows.map((row) => (
            <button
              key={row.weekId}
              type="button"
              className="report-week-row"
              onClick={() => {
                unlockWeeklyReportAudio();
                onOpenWeek(row.weekId);
              }}
            >
              <i className="report-dot" style={{ background: selfColor }} />
              <i className="report-dot" style={{ background: partnerColor }} />
              <i className="report-dot" style={{ background: REPORT_SHARED_COLOR }} />
              <span className="report-week-range">{row.range}</span>
              {row.justEnded ? (
                <span className="report-week-just">
                  <Clock aria-hidden="true" />
                  <span className="report-week-just-text">刚结束</span>
                </span>
              ) : null}
              <span className="report-week-line">{row.blurb}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
