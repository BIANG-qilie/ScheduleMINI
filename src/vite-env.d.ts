/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface Window {
  __scheduleOpenNow?: () => void;
  __scheduleOpenMark?: (kind: string, id: string) => void;
  SmWidget?: {
    notifyScheduleChanged?: () => void;
    consumeOpenNow?: () => boolean;
    consumeOpenMark?: () => string;
  };
  SmDayReplay?: {
    readDay?: (dayOffset: number) => string;
    readToday?: () => string;
    requestAccess?: () => void;
  };
}
