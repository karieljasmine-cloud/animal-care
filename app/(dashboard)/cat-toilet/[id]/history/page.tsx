import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { ja } from "date-fns/locale";
import CatToiletLogItem from "@/components/CatToiletLogItem";

type LogRow = {
  id: string;
  logType: string;
  changedAt: Date;
  staffName: string | null;
};

export default async function CatToiletHistoryPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const type = sp.type === "sand" || sp.type === "sheet" ? sp.type : "";

  const cat = await prisma.animal.findUnique({
    where: { id },
    select: { id: true, name: true, usesSystemToilet: true },
  });
  if (!cat) notFound();

  const [logs, sandCount, sheetCount] = await Promise.all([
    prisma.catToiletLog.findMany({
      where: { animalId: id, ...(type ? { logType: type } : {}) },
      orderBy: { changedAt: "desc" },
      select: { id: true, logType: true, changedAt: true, staffName: true },
    }),
    prisma.catToiletLog.count({ where: { animalId: id, logType: "sand" } }),
    prisma.catToiletLog.count({ where: { animalId: id, logType: "sheet" } }),
  ]);

  // 新しい順のまま年月ごとにまとめる
  const months: { label: string; logs: LogRow[] }[] = [];
  for (const log of logs) {
    const label = format(log.changedAt, "yyyy年M月", { locale: ja });
    const last = months[months.length - 1];
    if (last && last.label === label) {
      last.logs.push(log);
    } else {
      months.push({ label, logs: [log] });
    }
  }

  const oldest = logs.length > 0 ? logs[logs.length - 1].changedAt : null;

  const tabs = [
    { value: "", label: "全体", count: sandCount + sheetCount },
    { value: "sand", label: "🪣 猫砂（全替）", count: sandCount },
    ...(cat.usesSystemToilet || sheetCount > 0
      ? [{ value: "sheet", label: "📋 トイレシーツ", count: sheetCount }]
      : []),
  ];

  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <h1 className="text-2xl font-bold text-gray-800">📜 {cat.name} のトイレ履歴</h1>
        <Link href="/cat-toilet" className="text-sm text-green-600 hover:underline shrink-0 ml-3">
          ← 猫トイレ管理へ
        </Link>
      </div>
      <p className="text-xs text-gray-400 mb-4">
        {cat.usesSystemToilet ? "システムトイレ（砂＋シーツ）" : "猫砂のみ"}
        {oldest && `　／　${format(oldest, "yyyy年M月d日", { locale: ja })} 以降の記録をすべて表示しています`}
      </p>

      {/* 種類の絞り込み */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {tabs.map(({ value, label, count }) => (
          <Link
            key={value || "all"}
            href={value ? `/cat-toilet/${cat.id}/history?type=${value}` : `/cat-toilet/${cat.id}/history`}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              type === value
                ? "bg-green-600 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {label}
            <span className={`ml-1.5 text-xs ${type === value ? "text-green-100" : "text-gray-400"}`}>
              {count}件
            </span>
          </Link>
        ))}
      </div>

      {logs.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-400 text-sm">
          まだ記録がありません
        </div>
      ) : (
        <div className="space-y-4">
          {months.map((month) => (
            <div key={month.label} className="bg-white rounded-xl shadow-sm overflow-hidden">
              <div className="bg-gray-50 px-4 py-2 flex items-center justify-between border-b border-gray-100">
                <span className="text-sm font-bold text-gray-700">{month.label}</span>
                <span className="text-xs text-gray-400">{month.logs.length}件</span>
              </div>
              <div className="px-4 py-2 divide-y divide-gray-50">
                {month.logs.map((log) => (
                  <div key={log.id} className="py-1">
                    <CatToiletLogItem
                      id={log.id}
                      changedAt={log.changedAt.toISOString()}
                      staffName={log.staffName}
                      logType={log.logType}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-4 text-xs text-gray-400">
        ※ 記録は消さない限りずっと残ります。日時の修正・削除はこの画面からもできます
      </p>
    </div>
  );
}
