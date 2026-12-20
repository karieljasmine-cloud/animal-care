/**
 * 修正後の排泄チェック表が、重複のある枠をどう表示するかの確認（読み取り専用）。
 * 直近7日ぶんについて、修正前（空の記録が勝つと空欄になる）と修正後（合体）を比べる。
 */
import "dotenv/config";
import { PrismaClient } from "../app/generated/prisma";
const prisma = new PrismaClient();

async function main() {
  const from = new Date();
  from.setDate(from.getDate() - 7);

  const records = await prisma.dailyRecord.findMany({
    where: { recordDate: { gte: from } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true, animalId: true, recordDate: true, timeOfDay: true,
      stoolCondition: true, urineAmount: true,
      animal: { select: { name: true } },
    },
  });

  const groups = new Map<string, typeof records>();
  for (const r of records) {
    const key = `${r.animal.name}|${r.recordDate.toISOString().slice(0, 10)}|${r.timeOfDay ?? "AM"}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  let dup = 0;
  let wouldBeBlank = 0;

  for (const [key, rows] of groups) {
    if (rows.length < 2) continue;
    dup++;

    // 修正前：並び順が保証されないので、空の記録が最後に来ると空欄になる
    const last = rows[rows.length - 1];
    const before = `便=${last.stoolCondition ?? "空欄"} / 尿=${last.urineAmount ?? "空欄"}`;

    // 修正後：空で上書きしない合体ルール
    const rev = [...rows].reverse();
    const merged = {
      stool: rev.find((r) => r.stoolCondition !== null)?.stoolCondition ?? null,
      urine: rev.find((r) => r.urineAmount !== null)?.urineAmount ?? null,
    };
    const after = `便=${merged.stool ?? "空欄"} / 尿=${merged.urine ?? "空欄"}`;

    if (before !== after) wouldBeBlank++;
    console.log(`${key}\n   修正前: ${before}\n   修正後: ${after}${before !== after ? "  ← 直る" : ""}`);
  }

  console.log(`\n直近7日の重複枠: ${dup}組／うち表示が改善する枠: ${wouldBeBlank}組`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
