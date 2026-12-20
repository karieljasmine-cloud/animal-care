import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { format, subDays, startOfDay } from "date-fns";
import { ja } from "date-fns/locale";
import ExcretionChartClient from "@/components/ExcretionChartClient";
import { unstable_cache } from "next/cache";
import { auth } from "@/lib/auth";
import { buildStaffLabels } from "@/lib/staff-label";

const DAYS = 7;

function getChartData(fromDateStr: string, species: string) {
  return unstable_cache(
    async () => {
      const from = new Date(fromDateStr);
      const [animals, records] = await Promise.all([
        prisma.animal.findMany({
          where: { isActive: true, ...(species ? { species } : {}) },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
        prisma.dailyRecord.findMany({
          where: { recordDate: { gte: from } },
          // 同じ枠に記録が複数あるとき、どれを採用するかを固定するため古い順に並べる
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            animalId: true,
            recordDate: true,
            stoolCondition: true,
            urineAmount: true,
            timeOfDay: true,
            // 便・尿を入れた人。古い記録には入っていないので、その記録を作った人で代用する
            stoolStaffName: true,
            urineStaffName: true,
            staff: { select: { name: true } },
          },
        }),
      ]);
      return { animals, records };
    },
    ["excretion-chart-v2", fromDateStr, species || "all"],
    { revalidate: 30, tags: ["daily-records", "animals"] }
  )();
}

function weekLabel(offset: number) {
  if (offset === 0) return "今週";
  if (offset === 1) return "先週";
  return `${offset}週前`;
}

export default async function StoolChartPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; species?: string }>;
}) {
  const sp = await searchParams;
  const weekOffset = Math.max(0, parseInt(sp.week ?? "0") || 0);
  const species = sp.species ?? "";

  const today = startOfDay(new Date());
  const anchor = subDays(today, weekOffset * 7);
  const dates = Array.from({ length: DAYS }, (_, i) => subDays(anchor, DAYS - 1 - i));
  const from = dates[0];

  const { animals, records } = await getChartData(format(from, "yyyy-MM-dd"), species);

  const initialData: Record<
    string,
    {
      stoolCondition: string | null;
      urineAmount: string | null;
      stoolStaffName: string | null;
      urineStaffName: string | null;
      recordId: string | null;
    }
  > = {};
  for (const r of records) {
    const tod = r.timeOfDay ?? "AM";
    const key = `${r.animalId}_${format(new Date(r.recordDate), "yyyy-MM-dd")}_${tod}`;
    const prev = initialData[key];
    // 同じ枠に記録が複数ある場合は中身を合体させる。
    // 空（未記録）で上書きしないので、「入力したのに空欄に見える」ことがなくなる。
    // 値が入っているもの同士なら、古い順に見ているので新しい方が残る。
    const hasValue = r.stoolCondition !== null || r.urineAmount !== null;
    // 記入者は、採用した値と同じ記録のものを使う（名前だけ別の記録から来ないように）
    initialData[key] = {
      stoolCondition: r.stoolCondition ?? prev?.stoolCondition ?? null,
      stoolStaffName:
        r.stoolCondition !== null
          ? (r.stoolStaffName ?? r.staff.name)
          : (prev?.stoolStaffName ?? null),
      urineAmount: r.urineAmount ?? prev?.urineAmount ?? null,
      urineStaffName:
        r.urineAmount !== null
          ? (r.urineStaffName ?? r.staff.name)
          : (prev?.urineStaffName ?? null),
      recordId: hasValue ? r.id : (prev?.recordId ?? r.id),
    };
  }

  // マスに出す短いラベル（井川智路江 →「井」）。
  // 今ログインしている人の分も入れておき、入力した直後から凡例に名前が出るようにする。
  const session = await auth();
  const shownNames = Object.values(initialData).flatMap((c) => [c.stoolStaffName, c.urineStaffName]);
  const staffLabels = buildStaffLabels([...shownNames, session?.user?.name]);
  const legend = Object.entries(staffLabels).sort((a, b) => a[1].localeCompare(b[1], "ja"));

  const startLabel = format(dates[0], "M/d(E)", { locale: ja });
  const endLabel = format(dates[DAYS - 1], "M/d(E)", { locale: ja });

  const speciesTabs = [
    { value: "", label: "全体" },
    { value: "犬", label: "🐕 犬" },
    { value: "猫", label: "🐈 猫" },
  ];

  function weekUrl(w: number) {
    const p = new URLSearchParams();
    p.set("week", String(w));
    if (species) p.set("species", species);
    return `/daily-records/chart?${p.toString()}`;
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold text-gray-800">排泄チェック表</h1>
        <Link href="/daily-records" className="text-sm text-green-600 hover:underline">
          ← 日次記録へ
        </Link>
      </div>

      {/* 種別タブ */}
      <div className="flex gap-2 mb-3 flex-wrap">
        {speciesTabs.map(({ value, label }) => (
          <Link
            key={value}
            href={`/daily-records/chart?${new URLSearchParams({ ...(value ? { species: value } : {}), week: String(weekOffset) }).toString()}`}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              species === value
                ? "bg-green-600 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {/* 週ナビゲーション */}
      <div className="flex items-stretch mb-4 bg-white rounded-lg shadow-sm overflow-hidden">
        <Link
          href={weekUrl(weekOffset + 1)}
          className="flex-1 flex items-center gap-1 py-3 px-4 text-sm text-gray-600 hover:text-green-600 font-medium hover:bg-green-50 transition-colors"
        >
          ← 前の週
        </Link>
        <div className="text-center py-2 px-3 border-x border-gray-100 shrink-0">
          <div className="text-sm font-semibold text-gray-700">{weekLabel(weekOffset)}</div>
          <div className="text-xs text-gray-400">{startLabel} 〜 {endLabel}</div>
        </div>
        {weekOffset > 0 ? (
          <Link
            href={weekUrl(weekOffset - 1)}
            className="flex-1 flex items-center justify-end gap-1 py-3 px-4 text-sm text-gray-600 hover:text-green-600 font-medium hover:bg-green-50 transition-colors"
          >
            次の週 →
          </Link>
        ) : (
          <span className="flex-1 flex items-center justify-end gap-1 py-3 px-4 text-sm text-gray-300">次の週 →</span>
        )}
      </div>

      <div className="mb-3 bg-gray-50 rounded-lg p-3 text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1 items-center">
        <span className="font-medium text-gray-500">記号の意味：</span>
        <span><span className="text-green-700 font-bold">○</span> 良好</span>
        <span><span className="text-amber-700 font-bold">△</span> 軟便／少ない</span>
        <span><span className="text-red-700 font-bold">×</span> 下痢</span>
        <span><span className="font-bold">🩸</span> <span className="text-rose-700 font-medium">血便／血尿</span></span>
        <span><span className="text-slate-500 font-bold">－</span> 出なかった</span>
      </div>

      {legend.length > 0 && (
        <div className="mb-3 bg-gray-50 rounded-lg p-3 text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1 items-center">
          <span className="font-medium text-gray-500">記入した人：</span>
          {legend.map(([name, label]) => (
            <span key={name}>
              <span className="inline-block px-1 rounded bg-white border border-gray-300 font-bold text-gray-600">
                {label}
              </span>{" "}
              {name}
            </span>
          ))}
        </div>
      )}

      <ExcretionChartClient
        animals={animals}
        dates={dates}
        initialData={initialData}
        staffLabels={staffLabels}
      />

      <p className="mt-3 text-xs text-gray-400">
        ※ ☀朝=AM　★夜=PM　各ボタンをタップするたびに切り替わります
      </p>
    </div>
  );
}
