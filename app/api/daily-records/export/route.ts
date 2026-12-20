import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { format } from "date-fns";
import { ja } from "date-fns/locale";

/**
 * 日次記録のExcel出力。
 *   /api/daily-records/export?from=2026-01-01&to=2026-12-31&animalId=xxx&species=犬
 * from / to / animalId / species はどれも省略できる（省略すると全件）。
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  const animalId = sp.get("animalId");
  const species = sp.get("species");

  // to は「その日の終わりまで」。記録日は 0:00 なので翌日の手前までを範囲にする
  const toEnd = to ? new Date(`${to}T23:59:59.999Z`) : null;

  const records = await prisma.dailyRecord.findMany({
    where: {
      ...(animalId ? { animalId } : {}),
      ...(species ? { animal: { species } } : {}),
      ...(from || toEnd
        ? {
            recordDate: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(toEnd ? { lte: toEnd } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ recordDate: "asc" }, { timeOfDay: "asc" }, { animal: { name: "asc" } }],
    include: {
      animal: { select: { name: true, nameKana: true, species: true } },
      staff: { select: { name: true } },
    },
  });

  const mark = (b: boolean) => (b ? "○" : "");
  const timeLabel = (t: string | null) => (t === "PM" ? "夜" : t === "AM" ? "朝" : (t ?? ""));

  const rows = records.map((r) => ({
    日付: format(new Date(r.recordDate), "yyyy/MM/dd", { locale: ja }),
    曜日: format(new Date(r.recordDate), "E", { locale: ja }),
    時間帯: timeLabel(r.timeOfDay),
    個体名: r.animal.name,
    種類: r.animal.species,
    元気の良さ: r.energyLevel ?? "",
    食欲: r.appetite ?? "",
    食事量: r.foodAmount ?? "",
    便: r.stoolCondition ?? "",
    // 便・尿の記入者は、入れた人が分かっていればその人。古い記録は記録を作った人で代用する
    便の記入者: r.stoolCondition ? (r.stoolStaffName ?? r.staff.name) : "",
    尿: r.urineAmount ?? "",
    尿の記入者: r.urineAmount ? (r.urineStaffName ?? r.staff.name) : "",
    毛ブラシ: mark(r.brushing),
    爪切り: mark(r.nailTrimming),
    トリミング: mark(r.trimming),
    シャンプー: mark(r.shampoo),
    耳掃除: mark(r.earCleaning),
    ヒート: mark(r.inHeat),
    "怪我・異常": r.injury ?? "",
    備考: r.notes ?? "",
    記録者: r.staff.name,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  ws["!cols"] = [
    { wch: 11 }, { wch: 5 }, { wch: 6 }, { wch: 12 }, { wch: 6 },
    { wch: 9 }, { wch: 9 }, { wch: 12 }, { wch: 7 }, { wch: 14 },
    { wch: 7 }, { wch: 14 }, { wch: 7 }, { wch: 7 }, { wch: 9 },
    { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 20 }, { wch: 40 },
    { wch: 14 },
  ];
  // 見出し行に絞り込みを付けておく（Excel側で個体や日付を絞れる）
  if (rows.length > 0) ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: 20 } }) };

  XLSX.utils.book_append_sheet(wb, ws, "日次記録");

  // 圧縮しないと全期間で10MB近くなるので、必ず圧縮して渡す（2.4MB程度に収まる）
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true });

  // ファイル名に期間を入れておくと、年ごとに保存したときに見分けやすい
  const range = from && to ? `${from.replace(/-/g, "")}-${to.replace(/-/g, "")}` : format(new Date(), "yyyyMMdd");
  const filename = `日次記録_${range}.xlsx`;

  return new NextResponse(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
