// 重複記録をまとめたときに備考へ書き足した「※重複記録を統合（…）: …」の行は、
// あとから経緯をたどるための覚え書きなので、データとしては残しておきたい。
// ただし普段見る画面に出ると雑音になるため、表示するときだけこの行を取り除く。
const MERGE_TRACE = /^\s*※重複記録を統合/;

export function visibleNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const kept = notes
    .split("\n")
    .filter((line) => !MERGE_TRACE.test(line))
    .join("\n")
    .trim();
  return kept === "" ? null : kept;
}
