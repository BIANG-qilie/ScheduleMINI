export function inviteHeader(
  req: { headers: Record<string, string | string[] | undefined> },
  body: { inviteCode?: string } | null,
  roomCode: string,
): { code: string } | { status: number; error: string };

export function saveWeeklyReport(code: string, record: unknown): Promise<string>;

export function handleWeeklyReports(args: {
  req: unknown;
  res: unknown;
  method: string | undefined;
  parts: string[];
  code: string;
  rooms: Map<string, unknown>;
  ensureRoom: (code: string) => unknown;
  json: (res: unknown, status: number, body: unknown) => void;
  readBody: (req: unknown) => Promise<unknown>;
}): Promise<boolean>;
