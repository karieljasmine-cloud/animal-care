/**
 * バックアップを1つ作る処理の本体。
 * コマンドから使うときは prisma/backup-all.ts、
 * 元に戻す前の保険として prisma/restore-all.ts からも呼ぶ。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { PrismaClient } from "../app/generated/prisma";
import { TABLES, delegateOf } from "./backup-tables";

export const BACKUP_DIR = path.join(process.cwd(), "backups");
export const LOG_FILE = path.join(BACKUP_DIR, "バックアップの記録.txt");
const KEEP_DAYS = 35;

/** 日本時間の「いま」を 2026-12-21_223045 の形で返す（秒まで入れる） */
export function stampJst(d = new Date()): string {
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const s = jst.toISOString();
  return `${s.slice(0, 10)}_${s.slice(11, 13)}${s.slice(14, 16)}${s.slice(17, 19)}`;
}

/** 2026-12-21_223045 を「2026-12-21 22:30」の形にする（画面に出す用） */
export function prettyStamp(stamp: string): string {
  const [day, time] = stamp.split("_");
  return `${day} ${time.slice(0, 2)}:${time.slice(2, 4)}`;
}

/**
 * full-2026-12-21_223045.json.gz から日時を取り出す（違うファイルなら null）。
 * 秒を入れる前に作った full-2026-12-21_2230.json.gz も読めるようにしてある。
 */
export function stampOfFile(name: string): string | null {
  const m = name.match(/^full-(\d{4}-\d{2}-\d{2})_(\d{4}|\d{6})\.json\.gz$/);
  if (!m) return null;
  const time = m[2].length === 4 ? `${m[2]}00` : m[2];
  return `${m[1]}_${time}`;
}

/** backups/ にある自動バックアップを古い順に並べて返す */
export function listBackups(): string[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => stampOfFile(f) !== null)
    .sort(); // ファイル名＝日時なので文字列順＝古い順
}

export function log(line: string) {
  console.log(line);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.appendFileSync(LOG_FILE, line + "\n", "utf8");
}

export type Backup = {
  format: string;
  version: number;
  takenAt: string;
  takenAtJst: string;
  counts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
};

export function readBackup(file: string): Backup {
  const raw = file.endsWith(".gz")
    ? zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")
    : fs.readFileSync(file, "utf8");
  const data = JSON.parse(raw);
  if (data?.format !== "animal-care-full-backup") {
    throw new Error(`${file} は全体バックアップのファイルではありません`);
  }
  return data as Backup;
}

/**
 * 古い自動バックアップを整理する。
 *   ・直近35日分はすべて残す
 *   ・それより前は、その月のいちばん新しいものを1つだけ残す
 * 手で取った DailyRecord-all-*.json などには触らない。
 */
export function prune(): string[] {
  const files = listBackups();
  const limitStamp = stampJst(new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000)).slice(0, 10);

  // 古い順に見ていき、月ごとに「最後に見たもの」＝その月のいちばん新しいものを残す
  const keeperOfMonth = new Map<string, string>();
  for (const f of files) {
    const stamp = stampOfFile(f)!;
    if (stamp.slice(0, 10) >= limitStamp) continue;
    keeperOfMonth.set(stamp.slice(0, 7), f);
  }

  const removed: string[] = [];
  for (const f of files) {
    const stamp = stampOfFile(f)!;
    if (stamp.slice(0, 10) >= limitStamp) continue;
    if (keeperOfMonth.get(stamp.slice(0, 7)) === f) continue;
    fs.unlinkSync(path.join(BACKUP_DIR, f));
    removed.push(f);
  }
  return removed;
}

/** バックアップを1つ作って、そのファイルのパスを返す */
export async function createBackup(
  prisma: PrismaClient,
  opts: { prune?: boolean; note?: string } = {},
): Promise<string> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const takenAt = new Date();
  const stamp = stampJst(takenAt);
  const tables: Record<string, Record<string, unknown>[]> = {};
  const counts: Record<string, number> = {};

  for (const t of TABLES) {
    const rows = await delegateOf(prisma, t.name).findMany({ orderBy: { id: "asc" } });
    tables[t.name] = rows;
    counts[t.name] = rows.length;
  }

  const payload: Backup = {
    format: "animal-care-full-backup",
    version: 1,
    takenAt: takenAt.toISOString(),
    takenAtJst: stamp,
    counts,
    tables,
  };

  // 万が一同じ秒に2回走っても、前のファイルを上書きしないようにする
  let file = path.join(BACKUP_DIR, `full-${stamp}.json.gz`);
  for (let i = 2; fs.existsSync(file); i++) {
    file = path.join(BACKUP_DIR, `full-${stampJst(new Date(takenAt.getTime() + i * 1000))}.json.gz`);
  }
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 9 });
  fs.writeFileSync(file, gz);

  // 書けたファイルを読み直して、ちゃんと開けるか・件数が合うか確かめる
  const back = readBackup(file);
  for (const t of TABLES) {
    const n = (back.tables[t.name] ?? []).length;
    if (n !== counts[t.name]) {
      throw new Error(`${t.name}: 書き出し${counts[t.name]}件に対して読み直し${n}件`);
    }
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const mb = (gz.length / 1024 / 1024).toFixed(2);

  log(
    `${prettyStamp(stamp)}  OK  ${path.basename(file)}  ${mb}MB  合計${total}件` +
      (opts.note ? `  （${opts.note}）` : ""),
  );
  log(`    ${TABLES.map((t) => `${t.label} ${counts[t.name]}`).join(" / ")}`);

  if (opts.prune) {
    const removed = prune();
    if (removed.length > 0) {
      log(`    古いバックアップを${removed.length}件整理: ${removed.join(", ")}`);
    }
  }

  return file;
}
