/**
 * 日本時間での「今日」を yyyy-MM-dd 形式で返す。
 *
 * new Date().toISOString() は世界標準時（UTC）なので、日本時間の 0:00〜8:59 に使うと
 * 前日の日付になってしまう（朝のお世話の記録が前日に入る原因になる）。
 * サーバー・ブラウザのどちらで動いても同じ結果になるよう、Asia/Tokyo を明示して整形する。
 */
export function todayJst(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";

  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}
