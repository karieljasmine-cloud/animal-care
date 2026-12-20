/**
 * データベースの中身を丸ごと1つのファイルに書き出す（自動バックアップ）。
 *
 *   npm run backup                … バックアップを1つ作る
 *   npm run backup -- --no-prune  … 古いバックアップを整理しない
 *
 * 保存先は backups/ の中。ファイル名は full-2026-12-21_223045.json.gz のように
 * 日本時間の日付と時刻（秒まで）が入る。圧縮してあるので1つ1MB前後。
 * 何をいつ取ったかは backups/バックアップの記録.txt に1行ずつ残る。
 *
 * 【古いファイルの整理について】
 * 置きっぱなしだと増え続けるので、このスクリプトが作った full-*.json.gz だけを対象に
 *   ・直近35日分はすべて残す
 *   ・それより前は、その月のいちばん新しいものを1つだけ残す
 * という形に整理する。手で取った DailyRecord-all-*.json には一切触らない。
 * 整理をやめたいときは --no-prune を付ける。
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaClient } from "../app/generated/prisma";
import { BACKUP_DIR, LOG_FILE, createBackup, prettyStamp, stampJst } from "./backup-core";

const prisma = new PrismaClient();
const PRUNE = !process.argv.includes("--no-prune");

createBackup(prisma, { prune: PRUNE })
  .catch((e) => {
    const msg = e instanceof Error ? e.message : String(e);
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      fs.appendFileSync(LOG_FILE, `${prettyStamp(stampJst())}  失敗  ${msg}\n`, "utf8");
    } catch {
      // ログも書けないときは諦める
    }
    console.error("バックアップに失敗しました:", msg);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
