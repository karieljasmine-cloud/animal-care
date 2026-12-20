/**
 * 日次記録の重複（同じ個体・同じ日・同じ時間帯に複数の記録）を1本にまとめる。
 *
 *   npx tsx prisma/merge-duplicates.ts           … 下見だけ（DBは一切変更しない）
 *   npx tsx prisma/merge-duplicates.ts --apply   … 実際にまとめる
 *
 * どちらの場合も、実行前に DailyRecord 全件を backups/ に書き出す。
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../app/generated/prisma";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

type Row = Awaited<ReturnType<typeof prisma.dailyRecord.findMany>>[number];

/** 一番新しい「中身のある値」を採用する（行は古い順に並んでいる前提） */
function latest<T extends string | number>(vals: (T | null)[]): T | null {
  for (let i = vals.length - 1; i >= 0; i--) {
    const v = vals[i];
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return null;
}

/** 自由記述は消さずに全部残す（重複は除いて古い順に改行でつなぐ） */
function joinText(vals: (string | null)[]): string | null {
  const seen: string[] = [];
  for (const v of vals) {
    const t = v?.trim();
    if (t && !seen.includes(t)) seen.push(t);
  }
  return seen.length ? seen.join("\n") : null;
}

function distinct<T>(vals: (T | null)[]): T[] {
  const out: T[] = [];
  for (const v of vals) {
    if (v === null || v === undefined || v === "") continue;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

async function main() {
  const all = await prisma.dailyRecord.findMany({
    orderBy: { createdAt: "asc" },
    include: { animal: { select: { name: true } }, staff: { select: { name: true } } },
  });
  console.log(`日次記録の総件数: ${all.length}件`);

  // 同じ個体・同じ日・同じ時間帯でまとめる
  const groups = new Map<string, typeof all>();
  for (const r of all) {
    const key = `${r.animalId}|${r.recordDate.toISOString()}|${r.timeOfDay ?? ""}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const dups = [...groups.values()].filter((g) => g.length > 1);
  const affected = dups.reduce((s, g) => s + g.length, 0);
  console.log(`まとめる枠: ${dups.length}組（関係する記録 ${affected}件 → ${dups.length}件になる）`);

  // ---- バックアップ（何をするときでも必ず先に取る）----
  const dir = path.join(process.cwd(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = path.join(dir, `DailyRecord-all-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(all, null, 2), "utf8");
  console.log(`バックアップ: ${file}（${all.length}件）`);

  // ---- 1組ずつ、まとめた後の中身を計算する ----
  const plans: { base: Row; data: Record<string, unknown>; removeIds: string[] }[] = [];
  const conflicts: string[] = [];
  const photoLoss: string[] = [];
  const staffMixed: string[] = [];
  const traceSamples: string[] = [];

  for (const g of dups) {
    const base = g[0]; // 一番古い記録を残す（id が変わらないので既存のリンクが生きる）
    const label = `${g[0].animal.name} ${g[0].recordDate.toISOString().slice(0, 10)} ${g[0].timeOfDay ?? "-"}`;

    // 便・尿は「値」と「記入した人」を同じ記録から取る（名前だけ別の記録から来ないように）
    const pickStool = [...g].reverse().find((r) => r.stoolCondition !== null);
    const pickUrine = [...g].reverse().find((r) => r.urineAmount !== null);

    const data: Record<string, unknown> = {
      energyLevel: latest(g.map((r) => r.energyLevel)),
      appetite: latest(g.map((r) => r.appetite)),
      foodAmount: latest(g.map((r) => r.foodAmount)),
      urineAmount: pickUrine?.urineAmount ?? null,
      urineStaffId: pickUrine ? (pickUrine.urineStaffId ?? pickUrine.staffId) : null,
      urineStaffName: pickUrine ? (pickUrine.urineStaffName ?? pickUrine.staff.name) : null,
      stoolCondition: pickStool?.stoolCondition ?? null,
      stoolStaffId: pickStool ? (pickStool.stoolStaffId ?? pickStool.staffId) : null,
      stoolStaffName: pickStool ? (pickStool.stoolStaffName ?? pickStool.staff.name) : null,
      stoolPhotoUrl: latest(g.map((r) => r.stoolPhotoUrl)),
      injuryPhotoUrl: latest(g.map((r) => r.injuryPhotoUrl)),
      brushing: g.some((r) => r.brushing),
      nailTrimming: g.some((r) => r.nailTrimming),
      trimming: g.some((r) => r.trimming),
      shampoo: g.some((r) => r.shampoo),
      earCleaning: g.some((r) => r.earCleaning),
      inHeat: g.some((r) => r.inHeat),
      injury: joinText(g.map((r) => r.injury)),
      notes: joinText(g.map((r) => r.notes)),
    };
    plans.push({ base, data, removeIds: g.slice(1).map((r) => r.id) });

    // 値が食い違っていて、片方を捨てることになる項目を控えておく
    const checks: [string, unknown[]][] = [
      ["元気", distinct(g.map((r) => r.energyLevel))],
      ["食欲", distinct(g.map((r) => r.appetite))],
      ["食事量", distinct(g.map((r) => r.foodAmount))],
      ["尿", distinct(g.map((r) => r.urineAmount))],
      ["便", distinct(g.map((r) => r.stoolCondition))],
    ];
    const staffNames = distinct(g.map((r) => r.staff.name));

    // 値が食い違う枠は、採用しなかった値を備考に1行だけ残して記録を失わないようにする
    const conflictParts: string[] = [];
    for (const [name, vals] of checks) {
      if (vals.length > 1) {
        conflicts.push(`${label} / ${name}: ${vals.join(" → ")} （「${vals[vals.length - 1]}」を残す）`);
        conflictParts.push(`${name} ${vals.join("→")}`);
      }
    }
    // 記録者が複数いる枠と、値が食い違う枠は、備考に1行だけ足して記録を失わないようにする。
    // （記録者が1人で食い違いもない枠は、何も足さない）
    if (staffNames.length > 1 || conflictParts.length) {
      const parts = [`記録者 ${staffNames.join("・")}`];
      if (conflictParts.length) parts.push(`${conflictParts.join(" / ")}（新しい方を採用）`);
      const trace = `※重複記録を統合（${today}）: ${parts.join(" ― ")}`;
      data.notes = joinText([...g.map((r) => r.notes), trace]);
      traceSamples.push(`${label}\n    統合前の備考: ${joinText(g.map((r) => r.notes))?.replace(/\n/g, " ／ ") ?? "（なし）"}\n    統合後の備考: ${String(data.notes).replace(/\n/g, "\n                  ")}`);
    }
    for (const [name, key] of [["便の写真", "stoolPhotoUrl"], ["怪我の写真", "injuryPhotoUrl"]] as const) {
      const vals = distinct(g.map((r) => r[key]));
      if (vals.length > 1) photoLoss.push(`${label} / ${name}: ${vals.length}枚のうち新しい1枚だけ残る`);
    }
    if (staffNames.length > 1) {
      staffMixed.push(`${label} / 記録者: ${staffNames.join("・")} →「${g[0].staff.name}」名義になる`);
    }
  }

  console.log(`\n値が食い違う項目: ${conflicts.length}件`);
  for (const c of conflicts) console.log(`  ${c}`);
  console.log(`\n備考に1行足す枠: ${traceSamples.length}件`);
  for (const c of traceSamples.slice(0, 5)) console.log(`  ` + c);
  console.log(`\n写真が減る枠: ${photoLoss.length}件`);
  for (const c of photoLoss) console.log(`  ${c}`);
  console.log(`\n記録者が複数いる枠: ${staffMixed.length}件`);
  for (const c of staffMixed.slice(0, 15)) console.log(`  ${c}`);
  if (staffMixed.length > 15) console.log(`  … ほか ${staffMixed.length - 15}件`);

  if (!APPLY) {
    console.log(`\n--- 下見だけなので、DBは変更していません ---`);
    console.log(`実行するには: npx tsx prisma/merge-duplicates.ts --apply`);
    return;
  }

  // ---- 実行 ----
  let merged = 0;
  let removed = 0;
  for (const p of plans) {
    await prisma.$transaction([
      prisma.dailyRecord.update({ where: { id: p.base.id }, data: p.data }),
      prisma.dailyRecord.deleteMany({ where: { id: { in: p.removeIds } } }),
    ]);
    merged++;
    removed += p.removeIds.length;
    if (merged % 50 === 0) console.log(`  ${merged}/${plans.length}組 …`);
  }
  console.log(`\nまとめた枠: ${merged}組 / 削除した重複記録: ${removed}件`);

  const [left] = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*) AS c FROM (
      SELECT 1 FROM "DailyRecord" GROUP BY "animalId", "recordDate", "timeOfDay" HAVING COUNT(*) > 1
    ) x`;
  console.log(`残っている重複: ${Number(left.c)}組`);
  console.log(`日次記録の総件数: ${await prisma.dailyRecord.count()}件`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
