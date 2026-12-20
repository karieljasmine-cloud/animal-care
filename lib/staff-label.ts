/**
 * 氏名から、排泄チェック表のマスに入る短いラベルを作る。
 *
 * 原則は苗字の1文字目だけ（例: 井川智路江 →「井」）。
 * 同じ文字で始まる人が複数いるときは、その人たちだけ区別できる長さまで伸ばす
 * （例: 井川智路江・井上花子 →「井川」「井上」）。
 */
export function buildStaffLabels(names: (string | null | undefined)[]): Record<string, string> {
  const uniq = [...new Set(names.filter((n): n is string => !!n && n.trim() !== ""))].sort();
  const labels: Record<string, string> = {};

  // 先頭の文字が同じ人どうしをまとめる
  const groups = new Map<string, string[]>();
  for (const name of uniq) {
    const head = [...name.replace(/\s+/g, "")][0] ?? "?";
    const g = groups.get(head);
    if (g) g.push(name);
    else groups.set(head, [name]);
  }

  for (const [head, members] of groups) {
    if (members.length === 1) {
      labels[members[0]] = head;
      continue;
    }
    // ぶつかっている人たちは、全員が別々になる長さまで伸ばす
    let len = 2;
    const cut = (n: string) => [...n.replace(/\s+/g, "")].slice(0, len).join("");
    while (len < 8 && new Set(members.map(cut)).size < members.length) len++;
    for (const m of members) labels[m] = cut(m);
  }

  return labels;
}
