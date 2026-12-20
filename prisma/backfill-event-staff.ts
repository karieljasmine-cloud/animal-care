/**
 * 特記事項の「記録した人」を、監査ログから復元する。
 *
 *   npx tsx prisma/backfill-event-staff.ts           … 下見だけ
 *   npx tsx prisma/backfill-event-staff.ts --apply   … 実際に入れる
 *
 * 記録を作ったとき、ほぼ同時刻に監査ログ（特記事項 追加）が残っているので、
 * 作成時刻が近く、かつログの内容に個体名とタイトルが入っているものを対応させる。
 * 空欄の staffName を埋めるだけで、ほかの項目には触らない。
 */
import "dotenv/config";
import { PrismaClient } from "../app/generated/prisma";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");
const WINDOW_MS = 10_000; // 記録とログの時刻のずれの許容範囲

async function main() {
  const events = await prisma.animalEvent.findMany({
    where: { staffName: null },
    include: { animal: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const logs = await prisma.auditLog.findMany({
    where: { action: "特記事項 追加" },
    orderBy: { createdAt: "asc" },
  });
  console.log(`記録者が空の特記事項: ${events.length}件 / 監査ログ: ${logs.length}件`);

  const used = new Set<string>();
  let matched = 0;
  const plans: { id: string; label: string; staffId: string; staffName: string }[] = [];

  for (const ev of events) {
    const label = `${ev.animal.name}「${ev.title}」${ev.eventDate.toISOString().slice(0, 10)}`;
    // 時刻が近く、内容に個体名とタイトルが入っているログを探す
    const hit = logs.find((l) => {
      if (used.has(l.id)) return false;
      const gap = l.createdAt.getTime() - ev.createdAt.getTime();
      if (gap < -WINDOW_MS || gap > WINDOW_MS) return false;
      return l.detail.includes(ev.animal.name) && l.detail.includes(ev.title);
    });
    if (!hit) {
      console.log(`  × 見つからず: ${label}`);
      continue;
    }
    used.add(hit.id);
    matched++;
    plans.push({ id: ev.id, label, staffId: hit.userId, staffName: hit.userName });
  }

  console.log(`\n対応がついた: ${matched}件 / つかなかった: ${events.length - matched}件`);
  for (const p of plans.slice(0, 10)) console.log(`  ${p.label} → ${p.staffName}`);
  if (plans.length > 10) console.log(`  … ほか ${plans.length - 10}件`);

  if (!APPLY) {
    console.log(`\n--- 下見だけなので、DBは変更していません ---`);
    return;
  }
  for (const p of plans) {
    await prisma.animalEvent.update({
      where: { id: p.id },
      data: { staffId: p.staffId, staffName: p.staffName },
    });
  }
  const left = await prisma.animalEvent.count({ where: { staffName: null } });
  console.log(`\n入れました: ${plans.length}件 / まだ空のもの: ${left}件`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
