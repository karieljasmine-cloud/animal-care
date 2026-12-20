/** 重複の「まとめられるか」を判定するだけの読み取り専用スクリプト */
import "dotenv/config";
import { PrismaClient } from "../app/generated/prisma";
const prisma = new PrismaClient();
const n = (v: unknown) => Number(v as bigint);

async function main() {
  const rows = await prisma.$queryRaw<Record<string, bigint>[]>`
    SELECT
      COUNT(*) AS groups,
      SUM(CASE WHEN c = 2 THEN 1 ELSE 0 END) AS two_rows,
      SUM(CASE WHEN c >= 3 THEN 1 ELSE 0 END) AS three_or_more,
      SUM(CASE WHEN s > 1 OR u > 1 THEN 1 ELSE 0 END) AS excretion_conflict,
      SUM(CASE WHEN e > 1 OR ap > 1 OR nt > 1 OR inj > 1 THEN 1 ELSE 0 END) AS other_conflict,
      SUM(c) AS total_rows
    FROM (
      SELECT COUNT(*) AS c,
        COUNT(DISTINCT "stoolCondition") AS s,
        COUNT(DISTINCT "urineAmount") AS u,
        COUNT(DISTINCT "energyLevel") AS e,
        COUNT(DISTINCT "appetite") AS ap,
        COUNT(DISTINCT "notes") AS nt,
        COUNT(DISTINCT "injury") AS inj
      FROM "DailyRecord"
      GROUP BY "animalId", "recordDate", "timeOfDay"
      HAVING COUNT(*) > 1
    ) g`;
  const r = rows[0];
  console.log(`重複している枠: ${n(r.groups)}組（関係する記録は ${n(r.total_rows)}件）`);
  console.log(`  うち2件の重複: ${n(r.two_rows)}組 / 3件以上: ${n(r.three_or_more)}組`);
  console.log(`  便・尿の値が食い違う: ${n(r.excretion_conflict)}組`);
  console.log(`  元気・食欲・メモ・ケガが食い違う: ${n(r.other_conflict)}組`);

  // 表に「未記録」と表示されうる枠（便尿が入った行と、入っていない行が同居）
  const [blank] = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*) AS c FROM (
      SELECT COUNT(*) AS c,
        COUNT("stoolCondition") + COUNT("urineAmount") AS filled
      FROM "DailyRecord"
      GROUP BY "animalId", "recordDate", "timeOfDay"
      HAVING COUNT(*) > 1
        AND COUNT("stoolCondition") + COUNT("urineAmount") > 0
        AND COUNT(*) > (COUNT("stoolCondition") + COUNT("urineAmount")) / 2
    ) x`;
  console.log(`  排泄表で「未記録」に見えてしまいうる枠: ${n(blank.c)}組`);

  // いつから増えているか
  const byMonth = await prisma.$queryRaw<{ m: string; c: bigint }[]>`
    SELECT to_char("recordDate", 'YYYY-MM') AS m, COUNT(*) AS c FROM (
      SELECT "recordDate" FROM "DailyRecord"
      GROUP BY "animalId", "recordDate", "timeOfDay" HAVING COUNT(*) > 1
    ) x GROUP BY 1 ORDER BY 1`;
  console.log(`\n月別の重複件数:`);
  for (const b of byMonth) console.log(`  ${b.m} … ${n(b.c)}組`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
