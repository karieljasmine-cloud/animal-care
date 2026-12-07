"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setCatToiletType } from "@/app/actions/cat-toilet";

export default function CatToiletTypeToggle({
  animalId,
  usesSystemToilet,
}: {
  animalId: string;
  usesSystemToilet: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(usesSystemToilet);
  const [busy, setBusy] = useState(false);

  async function change(next: boolean) {
    if (busy || next === value) return;
    const prev = value;
    setValue(next);
    setBusy(true);
    try {
      await setCatToiletType(animalId, next);
      router.refresh();
    } catch {
      setValue(prev);
    } finally {
      setBusy(false);
    }
  }

  const options: { v: boolean; label: string }[] = [
    { v: true, label: "システムトイレ" },
    { v: false, label: "猫砂のみ" },
  ];

  return (
    <div className="flex items-center gap-1">
      {options.map(({ v, label }) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => change(v)}
          disabled={busy}
          aria-pressed={value === v}
          className={`text-[11px] px-2 py-0.5 rounded-full border transition-colors disabled:opacity-50 ${
            value === v
              ? "bg-green-600 text-white border-green-600 font-medium"
              : "bg-white text-gray-500 border-gray-300 hover:bg-gray-50"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
