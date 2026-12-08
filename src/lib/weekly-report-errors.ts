export function weeklyReportErrorMessage(input: { status?: number; code?: string }): string {
  if (input.code === "decrypt_failed") return "周报打不开";
  if (input.code === "missing_slice") return "这一周还没有双方的记录";
  if (input.code === "not_found" || input.status === 404) return "这一周还没有定稿";
  return "周报没有取到";
}
