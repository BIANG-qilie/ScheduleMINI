import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { laneGlyph } from "@/lib/near";

type Props = {
  open: boolean;
  selfName: string;
  partnerName: string;
  selfColor: string;
  partnerColor: string;
  onConfirm: (remember: boolean) => void;
  onDecline: () => void;
};

function Person({ name, color }: { name: string; color: string }) {
  return (
    <div className="near-start-person">
      <span
        className="near-start-avatar"
        style={{
          color,
          background: `color-mix(in srgb, ${color} 16%, white)`,
          boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 30%, white)`,
        }}
      >
        {laneGlyph(name)}
      </span>
      <span className="near-start-name">{name}</span>
    </div>
  );
}

function Heart() {
  return (
    <svg viewBox="0 0 24 22" aria-hidden>
      <path
        fill="currentColor"
        d="M12 19.4C7.2 15.8 3.2 12.7 3.2 8.7 3.2 6.1 5.1 4.2 7.6 4.2c1.5 0 2.8.7 3.6 1.8.8-1.1 2.1-1.8 3.6-1.8 2.5 0 4.4 1.9 4.4 4.5 0 4-4 7.1-7.2 10.7z"
      />
    </svg>
  );
}

export function NearStartDialog({
  open,
  selfName,
  partnerName,
  selfColor,
  partnerColor,
  onConfirm,
  onDecline,
}: Props) {
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    if (open) setRemember(false);
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="near-start-layer">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="near-start-title"
        className="near-start-card"
      >
        <div className="near-start-people">
          <Person name={selfName} color={selfColor} />
          <div className="near-start-link" aria-hidden>
            <span className="near-start-dash" />
            <span className="near-start-heart">
              <Heart />
            </span>
            <span className="near-start-dash" />
          </div>
          <Person name={partnerName} color={partnerColor} />
        </div>
        <h2 id="near-start-title">开始共处？</h2>
        <p className="near-start-with">
          和 <strong>{partnerName}</strong>
        </p>
        <label className="near-start-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          以后自动确认
        </label>
        <div className="near-start-actions">
          <button type="button" className="near-start-skip" onClick={onDecline}>
            这次不要
          </button>
          <button
            type="button"
            className="near-start-go"
            onClick={() => onConfirm(remember)}
          >
            确认开始
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
