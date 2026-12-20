"use client";

import { useState } from "react";

type Animal = { id: string; name: string; species: string };

/** 期間と個体を選んで、日次記録をExcelに出す。 */
export default function DailyRecordExport({
  animals,
  defaultAnimalId,
}: {
  animals: Animal[];
  defaultAnimalId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [animalId, setAnimalId] = useState(defaultAnimalId ?? "");

  const href = () => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (animalId) p.set("animalId", animalId);
    const q = p.toString();
    return q ? `/api/daily-records/export?${q}` : "/api/daily-records/export";
  };

  // よく使う期間をワンタッチで入れる
  const setYear = (year: number) => {
    setFrom(`${year}-01-01`);
    setTo(`${year}-12-31`);
  };
  const thisYear = new Date().getFullYear();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 transition-colors"
      >
        📊 Excelに出す
      </button>
    );
  }

  return (
    <div className="w-full bg-white rounded-xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-gray-700">日次記録をExcelに出す</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-xs text-gray-400 hover:text-gray-600"
        >
          閉じる
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setYear(thisYear)}
          className="px-3 py-1 rounded-full bg-gray-100 text-gray-600 text-xs hover:bg-gray-200"
        >
          {thisYear}年
        </button>
        <button
          type="button"
          onClick={() => setYear(thisYear - 1)}
          className="px-3 py-1 rounded-full bg-gray-100 text-gray-600 text-xs hover:bg-gray-200"
        >
          {thisYear - 1}年
        </button>
        <button
          type="button"
          onClick={() => { setFrom(""); setTo(""); }}
          className="px-3 py-1 rounded-full bg-gray-100 text-gray-600 text-xs hover:bg-gray-200"
        >
          全期間
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">開始日</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">終了日</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">個体</label>
          <select
            value={animalId}
            onChange={(e) => setAnimalId(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            <option value="">全個体</option>
            {animals.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}（{a.species}）
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <a
          href={href()}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 transition-colors"
        >
          ⬇ ダウンロード
        </a>
        <span className="text-xs text-gray-400">
          {from || to
            ? `${from || "最初"} 〜 ${to || "今日"}`
            : "期間を指定しないと全期間になります"}
        </span>
      </div>
    </div>
  );
}
