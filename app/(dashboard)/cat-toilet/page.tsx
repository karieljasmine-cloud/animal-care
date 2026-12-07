import { prisma } from "@/lib/prisma";
import { differenceInDays, format } from "date-fns";
import { ja } from "date-fns/locale";
import Link from "next/link";
import CatToiletButtons from "@/components/CatToiletButtons";
import CatToiletLogItem from "@/components/CatToiletLogItem";
import CatToiletTypeToggle from "@/components/CatToiletTypeToggle";

const SAND_ALERT_DAYS = 30;
const SHEET_ALERT_DAYS = 7;
// 一覧カードに表示する履歴の件数（砂・シーツそれぞれ）。これより古い記録は履歴ページで見る
const LOGS_PER_TYPE = 5;

type LogRow = {
  id: string;
  animalId: string;
  changedAt: Date;
  staffName: string | null;
};

export default async function CatToiletPage() {
  const cats = await prisma.animal.findMany({
    where: { isActive: true, species: "猫" },
    orderBy: { name: "asc" },
    select: { id: true, name: true, usesSystemToilet: true },
  });

  const catIds = cats.map((c) => c.id);

  // 砂とシーツは交換の頻度が違うため、必ず種類ごとに分けて取得する。
  // まとめて「直近N件」で取ると、頻繁に替える方の記録で埋まって
  // もう一方の最終交換日が表示から消えてしまう。
  const [sandRows, sheetRows] = catIds.length
    ? await Promise.all([
        prisma.catToiletLog.findMany({
          where: { animalId: { in: catIds }, logType: "sand" },
          orderBy: { changedAt: "desc" },
          select: { id: true, animalId: true, changedAt: true, staffName: true },
        }),
        prisma.catToiletLog.findMany({
          where: { animalId: { in: catIds }, logType: "sheet" },
          orderBy: { changedAt: "desc" },
          select: { id: true, animalId: true, changedAt: true, staffName: true },
        }),
      ])
    : [[] as LogRow[], [] as LogRow[]];

  // 新しい順に並んでいるので、個体ごとに先頭 LOGS_PER_TYPE 件が最新分になる
  function groupByAnimal(rows: LogRow[]) {
    const map = new Map<string, LogRow[]>();
    for (const row of rows) {
      const list = map.get(row.animalId);
      if (!list) {
        map.set(row.animalId, [row]);
      } else if (list.length < LOGS_PER_TYPE) {
        list.push(row);
      }
    }
    return map;
  }

  const sandByCat = groupByAnimal(sandRows);
  const sheetByCat = groupByAnimal(sheetRows);

  const now = new Date();

  function daysSince(date: Date | null): number | null {
    if (!date) return null;
    return differenceInDays(now, date);
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-gray-800">🐈 猫トイレ管理</h1>
      </div>

      <div className="mb-4 text-xs text-gray-500 bg-gray-50 rounded-lg px-4 py-2 flex flex-wrap gap-x-4 gap-y-1">
        <span>🟡 <span className="text-amber-700 font-medium">砂（全替）</span>：{SAND_ALERT_DAYS}日以上でアラート</span>
        <span>🟡 <span className="text-sky-700 font-medium">シーツ</span>：{SHEET_ALERT_DAYS}日以上でアラート</span>
        <span className="text-gray-400">※ 個体名の下のボタンでトイレの種類を切り替えられます（猫砂のみの子はシーツ欄が非表示になります）</span>
        <span className="text-gray-400">※ カードに出るのは直近{LOGS_PER_TYPE}件ずつ。それより前は「履歴をすべて見る」から</span>
      </div>

      {cats.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-400 text-sm">
          アクティブな猫の個体が登録されていません
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {cats.map((cat) => {
            const sandLogs = sandByCat.get(cat.id) ?? [];
            const sheetLogs = sheetByCat.get(cat.id) ?? [];
            const latestSand = sandLogs[0] ?? null;
            const latestSheet = sheetLogs[0] ?? null;
            const sandDays = daysSince(latestSand?.changedAt ?? null);
            const sheetDays = daysSince(latestSheet?.changedAt ?? null);
            const sandAlert = sandDays === null || sandDays >= SAND_ALERT_DAYS;
            // 猫砂のみの個体はシーツのアラートを出さない
            const sheetAlert =
              cat.usesSystemToilet && (sheetDays === null || sheetDays >= SHEET_ALERT_DAYS);

            return (
              <div
                key={cat.id}
                className={`bg-white rounded-xl shadow-sm p-4 border-l-4 ${
                  sandAlert || sheetAlert ? "border-red-400" : "border-green-400"
                }`}
              >
                <div className="mb-3">
                  <div className="font-bold text-gray-800 text-base mb-1.5">🐱 {cat.name}</div>
                  <CatToiletTypeToggle animalId={cat.id} usesSystemToilet={cat.usesSystemToilet} />
                </div>

                {/* 砂（全替） */}
                <div className={`rounded-lg px-3 py-2 ${sandAlert ? "bg-red-50" : "bg-amber-50"} ${cat.usesSystemToilet ? "mb-2" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-700">🪣 猫砂（全替）</span>
                    {sandAlert && (
                      <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">
                        ⚠️ 要交換
                      </span>
                    )}
                  </div>
                  <div className={`text-xs mt-1 ${sandAlert ? "text-red-600" : "text-gray-500"}`}>
                    {latestSand ? (
                      <>
                        最終交換：{format(latestSand.changedAt, "M月d日(E)", { locale: ja })}
                        　<span className="font-semibold">{sandDays}日経過</span>
                        {latestSand.staffName && (
                          <span className="text-gray-400">　👤 {latestSand.staffName}</span>
                        )}
                      </>
                    ) : (
                      <span className="text-red-500 font-medium">記録なし ⚠️</span>
                    )}
                  </div>
                  {sandLogs.length > 0 && (
                    <div className="mt-2 border-t border-amber-100 pt-1.5 space-y-0.5">
                      {sandLogs.map((log) => (
                        <CatToiletLogItem
                          key={log.id}
                          id={log.id}
                          changedAt={log.changedAt.toISOString()}
                          staffName={log.staffName}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* シーツ（システムトイレの個体のみ） */}
                {cat.usesSystemToilet && (
                  <div className={`rounded-lg px-3 py-2 ${sheetAlert ? "bg-red-50" : "bg-sky-50"}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-gray-700">📋 トイレシーツ</span>
                      {sheetAlert && (
                        <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">
                          ⚠️ 要交換
                        </span>
                      )}
                    </div>
                    <div className={`text-xs mt-1 ${sheetAlert ? "text-red-600" : "text-gray-500"}`}>
                      {latestSheet ? (
                        <>
                          最終交換：{format(latestSheet.changedAt, "M月d日(E)", { locale: ja })}
                          　<span className="font-semibold">{sheetDays}日経過</span>
                          {latestSheet.staffName && (
                            <span className="text-gray-400">　👤 {latestSheet.staffName}</span>
                          )}
                        </>
                      ) : (
                        <span className="text-red-500 font-medium">記録なし ⚠️</span>
                      )}
                    </div>
                    {sheetLogs.length > 0 && (
                      <div className="mt-2 border-t border-sky-100 pt-1.5 space-y-0.5">
                        {sheetLogs.map((log) => (
                          <CatToiletLogItem
                            key={log.id}
                            id={log.id}
                            changedAt={log.changedAt.toISOString()}
                            staffName={log.staffName}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <CatToiletButtons animalId={cat.id} usesSystemToilet={cat.usesSystemToilet} />

                <Link
                  href={`/cat-toilet/${cat.id}/history`}
                  className="block mt-2 text-center text-xs text-green-700 hover:text-green-800 hover:underline"
                >
                  📜 履歴をすべて見る →
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
