/**
 * バックアップから元に戻す（万が一のときの戻し道）。
 *
 *   npx tsx prisma/restore-all.ts                              … 一番新しいバックアップの中身を下見
 *   npx tsx prisma/restore-all.ts backups/full-xxxx.json.gz     … そのファイルを下見
 *   npx tsx prisma/restore-all.ts --apply                       … 全部戻す
 *   npx tsx prisma/restore-all.ts --table DailyRecord --apply   … 日次記録だけ戻す
 *   npx tsx prisma/restore-all.ts --apply --delete-extra        … バックアップに無い記録は消して、完全に同じ状態にする
 *
 * --apply を付けないかぎりデータベースには一切触らない。
 * --apply を付けたときは、何かする前にまず今の状態のバックアップを取る。
 *
 * 既定では「バックアップにある記録を入れ直す／上書きする」だけで、
 * バックアップより後に増えた記録は消さない。
 * バックアップを取った時点に丸ごと戻したいときだけ --delete-extra を付ける。
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../app/generated/prisma";
import { TABLES, delegateOf, reviveDates, type TableName } from "./backup-tables";
import { BACKUP_DIR, createBackup, listBackups, prettyStamp, readBackup } from "./backup-core";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const DELETE_EXTRA = args.includes("--delete-extra");
const only = (() => {
  const i = args.indexOf("--table");
  return i >= 0 ? (args[i + 1] as TableName | undefined) : undefined;
})();
const given = args.find((a) => !a.startsWith("--") && a !== only);

const CHUNK = 200;

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

async function main() {
  const file =
    given ??
    (() => {
      const all = listBackups();
      if (all.length === 0) throw new Error("backups/ に自動バックアップがありません");
      return path.join(BACKUP_DIR, all[all.length - 1]);
    })();

  if (!fs.existsSync(file)) throw new Error(`${file} が見つかりません`);

  const backup = readBackup(file);
  const targets = TABLES.filter((t) => !only || t.name === only);
  if (only && targets.length === 0) {
    throw new Error(`--table ${only} という表はありません（${TABLES.map((t) => t.name).join(", ")}）`);
  }

  console.log(`バックアップ: ${path.basename(file)}（${prettyStamp(backup.takenAtJst)} 時点）`);
  console.log("");
  console.log("  表            バックアップ      今のDB");
  for (const t of targets) {
    const inBackup = (backup.tables[t.name] ?? []).length;
    const now = await delegateOf(prisma, t.name).count();
    const mark = inBackup === now ? "" : "  ←違う";
    console.log(`  ${t.label.padEnd(8, "　")} ${String(inBackup).padStart(8)}件 ${String(now).padStart(8)}件${mark}`);
  }
  console.log("");

  if (!APPLY) {
    console.log("下見だけです。実際に戻すには --apply を付けてください。");
    return;
  }

  // 戻す前に、今の状態のバックアップを取っておく（戻した操作自体を取り消せるように）
  const safety = await createBackup(prisma, { note: "戻す前の保険" });
  console.log(`戻す前の状態を ${path.basename(safety)} に保存しました`);
  console.log("");

  if (DELETE_EXTRA) {
    // 参照される側を先に消すとFKで怒られるので、逆順（子→親）で消す
    for (const t of [...targets].reverse()) {
      const keep = new Set((backup.tables[t.name] ?? []).map((r) => r.id as string));
      const nowRows = await delegateOf(prisma, t.name).findMany({ select: { id: true } });
      const extra = nowRows.map((r) => r.id as string).filter((id) => !keep.has(id));
      if (extra.length === 0) continue;
      for (const part of chunks(extra, CHUNK)) {
        await (delegateOf(prisma, t.name) as unknown as {
          deleteMany: (a: unknown) => Promise<{ count: number }>;
        }).deleteMany({ where: { id: { in: part } } });
      }
      console.log(`${t.label}: バックアップに無い${extra.length}件を削除`);
    }
  }

  for (const t of targets) {
    const rows = (backup.tables[t.name] ?? []).map((r) => reviveDates(r, t.dateFields));
    if (rows.length === 0) {
      console.log(`${t.label}: バックアップに記録なし`);
      continue;
    }
    const d = delegateOf(prisma, t.name);
    let done = 0;
    const failed: string[] = [];
    for (const part of chunks(rows, CHUNK)) {
      try {
        await prisma.$transaction(
          part.map((row) => {
            const { id, ...rest } = row;
            return d.upsert({ where: { id }, create: row, update: rest }) as never;
          }),
        );
        done += part.length;
      } catch {
        // まとめて入らなかったときは1件ずつ試して、入らなかったものだけ控える
        for (const row of part) {
          const { id, ...rest } = row;
          try {
            await d.upsert({ where: { id }, create: row, update: rest });
            done++;
          } catch (e) {
            failed.push(`${String(id)}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
          }
        }
      }
      process.stdout.write(`\r${t.label}: ${done}/${rows.length}件`);
    }
    process.stdout.write(`\r${t.label}: ${done}/${rows.length}件 入れ直しました\n`);
    if (failed.length > 0) {
      console.log(`  入らなかったもの ${failed.length}件:`);
      for (const f of failed.slice(0, 10)) console.log(`    ${f}`);
      if (failed.length > 10) console.log(`    …ほか${failed.length - 10}件`);
    }
  }

  console.log("");
  console.log("戻し終わりました。画面を開いて中身を確かめてください。");
}

main()
  .catch((e) => {
    console.error("失敗しました:", e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
