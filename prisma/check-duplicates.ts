/**
 * 日次記録（DailyRecord）の重複調査スクリプト。読み取りのみで、データは一切変更しない。
 * 実行: npx tsx prisma/check-duplicates.ts
 */
import "dotenv/config";
import { PrismaClient } from "../app/generated/prisma";

const prisma = new PrismaClient();

const n = (v: unknown) => Number(v as bigint);

async function main() {
  const [total] = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*) AS c FROM "DailyRecord"`;
  console.log(`日次記録の総件数: ${n(total.c)}件`);

  // 記録日に時刻成分が入っていないか（入っていると「同じ日」でも別物として扱われる）
  const times = await prisma.$queryRaw<{ t: string; c: bigint }[]>`
    SELECT "recordDate"::time::text AS t, COUNT(*) AS c
    FROM "DailyRecord" GROUP BY 1 ORDER BY 2 DESC LIMIT 10`;
  console.log(`\n記録日に含まれる時刻の内訳:`);
  for (const r of times) console.log(`  ${r.t} … ${n(r.c)}件`);

  // 時間帯が未設定の記録（表では朝(AM)の欄に表示されるが、表からの入力では見つけられない）
  const [noTod] = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*) AS c FROM "DailyRecord" WHERE "timeOfDay" IS NULL`;
  console.log(`\n時間帯(timeOfDay)が未設定の記録: ${n(noTod.c)}件`);

  const tods = await prisma.$queryRaw<{ t: string | null; c: bigint }[]>`
    SELECT "timeOfDay" AS t, COUNT(*) AS c FROM "DailyRecord" GROUP BY 1 ORDER BY 2 DESC`;
  console.log(`時間帯の内訳:`);
  for (const r of tods) console.log(`  ${r.t ?? "(未設定)"} … ${n(r.c)}件`);

  // 同じ個体・同じ記録日・同じ時間帯の重複
  const dups = await prisma.$queryRaw<
    { animalId: string; name: string; d: Date; t: string | null; c: bigint }[]
  >`
    SELECT d."animalId", a."name", d."recordDate" AS d, d."timeOfDay" AS t, COUNT(*) AS c
    FROM "DailyRecord" d
    JOIN "Animal" a ON a.id = d."animalId"
    GROUP BY d."animalId", a."name", d."recordDate", d."timeOfDay"
    HAVING COUNT(*) > 1
    ORDER BY d."recordDate" DESC`;

  console.log(`\n=== 重複している組み合わせ: ${dups.length}組 ===`);
  if (dups.length === 0) {
    console.log("重複はありません。");
  }

  // 日付だけ（時間帯を無視）で見た重複も確認する
  const dupsByDate = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*) AS c FROM (
      SELECT d."animalId", d."recordDate"::date
      FROM "DailyRecord" d
      GROUP BY 1, 2
      HAVING COUNT(*) > 2
    ) x`;
  console.log(`同じ個体・同じ日に3件以上ある組み合わせ: ${n(dupsByDate[0].c)}組（朝夜2件は正常）`);

  for (const g of dups.slice(0, 40)) {
    const rows = await prisma.dailyRecord.findMany({
      where: { animalId: g.animalId, recordDate: g.d, timeOfDay: g.t },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        createdAt: true,
        stoolCondition: true,
        urineAmount: true,
        energyLevel: true,
        appetite: true,
        notes: true,
        injury: true,
        inHeat: true,
        staff: { select: { name: true } },
      },
    });

    const dateStr = new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(g.d);

    console.log(`\n■ ${g.name} / ${dateStr} / ${g.t ?? "(時間帯なし)"} … ${n(g.c)}件`);
    for (const r of rows) {
      const parts = [
        `便=${r.stoolCondition ?? "-"}`,
        `尿=${r.urineAmount ?? "-"}`,
        `元気=${r.energyLevel ?? "-"}`,
        `食欲=${r.appetite ?? "-"}`,
        r.injury ? `ケガ=${r.injury}` : null,
        r.inHeat ? "ヒート" : null,
        r.notes ? `メモ=${r.notes.slice(0, 20)}` : null,
      ].filter(Boolean);
      console.log(
        `   - ${r.staff?.name ?? "不明"} が ${new Intl.DateTimeFormat("ja-JP", {
          timeZone: "Asia/Tokyo",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }).format(r.createdAt)} に作成　${parts.join(" / ")}`
      );
    }

    // 中身が食い違っているか（食い違っていれば、どちらが表示されるかで値が変わる）
    const conflict = ["stoolCondition", "urineAmount"].some((f) => {
      const vals = rows.map((r) => (r as unknown as Record<string, unknown>)[f]).filter((v) => v !== null);
      return new Set(vals).size > 1;
    });
    if (conflict) console.log(`   ⚠️ 便・尿の値が食い違っています（表示が入れ替わる可能性あり）`);
  }

  if (dups.length > 40) console.log(`\n…ほか ${dups.length - 40}組は省略`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
