export function storyFromMemberSlices(args: {
  slices: { memberId: string; slice: unknown }[];
  weekId: string;
  now: Date;
  previousTemplateIds?: Record<string, string>;
}): Promise<unknown>;

export function previewWeek(now: Date): { id: string; start: string; end: string };

export function toastCopy(story: unknown): { title: string; body: string };

export function encryptPayload(code: string, data: unknown): Promise<string>;

export function decryptPayload(code: string, payload: string): Promise<unknown>;

export function normalizeInviteCode(code: string): string;
