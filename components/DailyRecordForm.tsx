"use client";

import {
  createDailyRecord,
  updateDailyRecord,
  type DailyRecordFormState,
} from "@/app/actions/daily-records";
import SubmitButton from "@/components/SubmitButton";
import { format } from "date-fns";
import { todayJst } from "@/lib/date";
import { useActionState, useState } from "react";

type Animal = { id: string; name: string; species: string };

type RecordData = {
  id: string;
  animalId: string;
  recordDate: Date;
  timeOfDay: string | null;
  energyLevel: number | null;
  appetite: string | null;
  foodAmount: string | null;
  brushing: boolean;
  nailTrimming: boolean;
  trimming: boolean;
  shampoo: boolean;
  earCleaning: boolean;
  inHeat: boolean;
  injury: string | null;
  injuryPhotoUrl: string | null;
  notes: string | null;
};

export default function DailyRecordForm({
  animals,
  defaultAnimalId,
  defaultDate,
  defaultTimeOfDay,
  record,
}: {
  animals: Animal[];
  defaultAnimalId?: string;
  defaultDate?: string;
  defaultTimeOfDay?: string;
  record?: RecordData;
}) {
  const [injuryPreview, setInjuryPreview] = useState<string | null>(record?.injuryPhotoUrl ?? null);

  const action = record ? updateDailyRecord.bind(null, record.id) : createDailyRecord;
  const [state, formAction] = useActionState<DailyRecordFormState, FormData>(action, null);

  // 保存できなかったとき、React はフォームを初期値に戻してしまう。
  // サーバーが返してくれた入力内容があれば、そちらを初期値にして打ち直しを防ぐ。
  const sent = state?.values;
  const text = (name: string, fallback: string) => sent?.[name] ?? fallback;
  const checked = (name: string, fallback: boolean) =>
    sent ? sent[name] === "on" : fallback;

  // 健康状態に中身があれば、折りたたみを開いた状態で表示する
  const healthHasValue = sent
    ? !!sent.energyLevel || !!sent.appetite || !!sent.foodAmount
    : record?.energyLevel != null || !!record?.appetite || !!record?.foodAmount;

  return (
    <form key={state?.attempt ?? 0} action={formAction} encType="multipart/form-data" className="bg-white rounded-xl shadow-sm p-6 space-y-6">
      {/* 保存できなかったときの案内（入力した内容はそのまま残っている） */}
      {state?.message && (
        <div
          aria-live="polite"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p>⚠ {state.message}</p>
          {state.conflictId && (
            <a
              href={`/daily-records/${state.conflictId}/edit`}
              className="mt-2 inline-block font-medium text-amber-900 underline hover:no-underline"
            >
              すでにある記録を開く →
            </a>
          )}
        </div>
      )}

      {/* 基本 */}
      <div className="grid grid-cols-1 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">個体 *</label>
          <select
            name="animalId"
            required
            defaultValue={text("animalId", record?.animalId ?? defaultAnimalId ?? "")}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            <option value="">選択してください</option>
            {animals.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.species})
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">記録日 *</label>
            <input
              type="date"
              name="recordDate"
              required
              defaultValue={text(
                "recordDate",
                record
                  ? format(new Date(record.recordDate), "yyyy-MM-dd")
                  : (defaultDate ?? todayJst())
              )}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">時間帯</label>
            <select
              name="timeOfDay"
              defaultValue={text("timeOfDay", record?.timeOfDay ?? defaultTimeOfDay ?? "AM")}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="AM">☀ 朝</option>
              <option value="PM">★ 夜</option>
            </select>
          </div>
        </div>
      </div>

      {/* 健康状態（気になることがある時だけ開く） */}
      <Section
        title="健康状態"
        hint="気になることがある時だけ記入（いつも通りなら開かなくて大丈夫です）"
        collapsible
        defaultOpen={healthHasValue}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">元気の良さ</label>
            <select
              name="energyLevel"
              defaultValue={text("energyLevel", record?.energyLevel?.toString() ?? "")}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="">記入しない（いつも通り）</option>
              <option value="1">⭐ とても元気がない</option>
              <option value="2">⭐⭐ 元気がない</option>
              <option value="3">⭐⭐⭐ 普通</option>
              <option value="4">⭐⭐⭐⭐ 元気</option>
              <option value="5">⭐⭐⭐⭐⭐ とても元気</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">食欲</label>
            <select
              name="appetite"
              defaultValue={text("appetite", record?.appetite ?? "")}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="">記入しない（いつも通り）</option>
              <option value="良好">良好</option>
              <option value="普通">普通</option>
              <option value="少ない">少ない</option>
              <option value="食べない">食べない</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">食事量</label>
            <input
              type="text"
              name="foodAmount"
              defaultValue={text("foodAmount", record?.foodAmount ?? "")}
              placeholder="例: 完食"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
        </div>
      </Section>

      {/* ケア */}
      <Section title="ケア">
        <div className="flex flex-wrap gap-5">
          {[
            { name: "brushing", label: "毛ブラシ", checked: record?.brushing },
            { name: "nailTrimming", label: "爪切り", checked: record?.nailTrimming },
            { name: "trimming", label: "トリミング", checked: record?.trimming },
            { name: "shampoo", label: "シャンプー", checked: record?.shampoo },
            { name: "earCleaning", label: "耳掃除", checked: record?.earCleaning },
          ].map((item) => (
            <label key={item.name} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name={item.name}
                defaultChecked={checked(item.name, item.checked ?? false)}
                className="w-5 h-5 rounded border-gray-300 text-green-600 focus:ring-green-500"
              />
              <span className="text-sm text-gray-700">{item.label}</span>
            </label>
          ))}
        </div>
      </Section>

      {/* ヒート */}
      <Section title="ヒート">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            name="inHeat"
            defaultChecked={checked("inHeat", record?.inHeat ?? false)}
            className="w-5 h-5 rounded border-gray-300 text-pink-500 focus:ring-pink-400"
          />
          <span className="text-sm text-gray-700">🌸 ヒート中</span>
        </label>
      </Section>

      {/* 怪我 */}
      <Section title="怪我・異常">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">怪我・異常の内容</label>
          <input
            type="text"
            name="injury"
            defaultValue={text("injury", record?.injury ?? "")}
            placeholder="怪我や異常がある場合に記入"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
        <div className="mt-3">
          <label className="block text-sm font-medium text-gray-700 mb-1">怪我の写真</label>
          <input
            type="file"
            name="injuryPhoto"
            accept="image/*"
            className="text-sm text-gray-500"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setInjuryPreview(URL.createObjectURL(file));
            }}
          />
          {injuryPreview && (
            <img src={injuryPreview} alt="怪我の写真" className="mt-1 h-20 rounded object-cover" />
          )}
        </div>
      </Section>

      {/* 備考 */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">備考・特記事項</label>
        <textarea
          name="notes"
          rows={3}
          defaultValue={text("notes", record?.notes ?? "")}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      <div className="flex gap-3">
        <SubmitButton
          className="bg-green-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-green-700 transition-colors disabled:opacity-60"
          loadingText={record ? "更新中..." : "記録中..."}
        >
          {record ? "更新する" : "記録する"}
        </SubmitButton>
        <a
          href="/daily-records"
          className="bg-gray-100 text-gray-700 px-6 py-2 rounded-lg font-medium hover:bg-gray-200 transition-colors"
        >
          キャンセル
        </a>
      </div>
    </form>
  );
}

function Section({
  title,
  hint,
  collapsible,
  defaultOpen,
  children,
}: {
  title: string;
  hint?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  if (collapsible) {
    return (
      <details open={defaultOpen} className="group border border-gray-200 rounded-lg bg-gray-50">
        <summary className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
          <span>
            <span className="font-medium text-gray-700">{title}</span>
            {hint && <span className="block text-xs text-gray-500 mt-0.5">{hint}</span>}
          </span>
          <span className="shrink-0 text-xs text-gray-500">
            <span className="group-open:hidden">▼ 開く</span>
            <span className="hidden group-open:inline">▲ 閉じる</span>
          </span>
        </summary>
        <div className="px-4 pt-1 pb-4">{children}</div>
      </details>
    );
  }

  return (
    <div>
      <h3 className="font-medium text-gray-700 border-b pb-2 mb-4">{title}</h3>
      {children}
    </div>
  );
}
