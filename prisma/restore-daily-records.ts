/**
 * バックアップから日次記録を元に戻す（万が一のときの戻し道）。
 *
 *   npx tsx prisma/restore-daily-records.ts backups/DailyRecord-all-xxxx.json           … 下見だけ
 *   npx tsx prisma/restore-daily-records.ts backups/DailyRecord-all-xxxx.json --apply   … 実際に戻す
 *
 * --apply をつけると、今ある日次記録を全部消してからバックアップの内容を入れ直す。
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaClient } from "../app/generated/prisma";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const file = args.find((a) => !a.startsWith("--"));

async function main() {
  if (!file) throw new Error("バックアップのファイルを指定してください");
  const raw: Record<string, unknown>[] = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(`バックアップ: ${file}（${raw.length}件）`);
  console.log(`今のDBの日次記録: ${await prisma.dailyRecord.count()}件`);

  // include で付けた animal / staff は書き戻せないので落とす
  const rows = raw.map((r) => {
    const { animal, staff, ...rest } = r as Record<string, unknown>;
    void animal; void staff;
    return {
      ...rest,
      recordDate: new Date(rest.recordDate as string),
      createdAt: new Date(rest.createdAt as string),
      updatedAt: new Date(rest.updatedAt as string),
    } as never;
  });

  if (!APPLY) {
    console.log(`\n--- 下見だけなので、DBは変更していません ---`);
    console.log(`戻すには: npx tsx prisma/restore-daily-records.ts ${file} --apply`);
    return;
  }

  await prisma.$transaction([
    prisma.dailyRecord.deleteMany({}),
    prisma.dailyRecord.createMany({ data: rows }),
  ]);
  console.log(`戻しました。今の日次記録: ${await prisma.dailyRecord.count()}件`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
