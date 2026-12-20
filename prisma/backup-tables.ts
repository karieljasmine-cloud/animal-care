/**
 * バックアップ・復元で共通に使う「表の一覧」。
 *
 * 並び順には意味がある。あとから戻すときは、参照される側（個体・スタッフ）を
 * 先に入れないと入らないので、この順番のまま上から入れていく。
 * スキーマに表を足したら、ここにも足すこと。
 */
import type { PrismaClient } from "../app/generated/prisma";

export type TableName =
  | "User"
  | "Animal"
  | "Medication"
  | "DailyRecord"
  | "MedicationLog"
  | "Vaccine"
  | "WeightRecord"
  | "AnimalEvent"
  | "CatToiletLog"
  | "AuditLog";

export type TableSpec = {
  /** バックアップのファイルに入れる名前 */
  name: TableName;
  /** 画面に出すときの日本語名 */
  label: string;
  /** 日付として入れ直す必要がある項目（JSONでは文字列になってしまうため） */
  dateFields: string[];
};

export const TABLES: TableSpec[] = [
  { name: "User", label: "スタッフ", dateFields: ["createdAt", "updatedAt"] },
  {
    name: "Animal",
    label: "個体",
    dateFields: [
      "birthDate",
      "intakeDate",
      "transferDate",
      "deathDate",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "Medication",
    label: "お薬",
    dateFields: [
      "startDate",
      "endDate",
      "administeredAt",
      "openedAt",
      "createdAt",
      "updatedAt",
    ],
  },
  {
    name: "DailyRecord",
    label: "日次記録",
    dateFields: ["recordDate", "createdAt", "updatedAt"],
  },
  {
    name: "MedicationLog",
    label: "投薬の記録",
    dateFields: ["logDate", "createdAt"],
  },
  {
    name: "Vaccine",
    label: "ワクチン",
    dateFields: ["vaccinatedAt", "nextDueDate", "createdAt"],
  },
  {
    name: "WeightRecord",
    label: "体重",
    dateFields: ["recordedAt", "createdAt"],
  },
  {
    name: "AnimalEvent",
    label: "特記事項",
    dateFields: ["eventDate", "createdAt", "updatedAt"],
  },
  {
    name: "CatToiletLog",
    label: "猫トイレ",
    dateFields: ["changedAt", "createdAt"],
  },
  { name: "AuditLog", label: "操作の記録", dateFields: ["createdAt"] },
];

/** 表の名前から Prisma の窓口を引く */
type Delegate = {
  findMany: (args?: unknown) => Promise<Record<string, unknown>[]>;
  count: () => Promise<number>;
  createMany: (args: unknown) => Promise<{ count: number }>;
  upsert: (args: unknown) => Promise<unknown>;
};

export function delegateOf(prisma: PrismaClient, name: TableName): Delegate {
  const map: Record<TableName, unknown> = {
    User: prisma.user,
    Animal: prisma.animal,
    Medication: prisma.medication,
    DailyRecord: prisma.dailyRecord,
    MedicationLog: prisma.medicationLog,
    Vaccine: prisma.vaccine,
    WeightRecord: prisma.weightRecord,
    AnimalEvent: prisma.animalEvent,
    CatToiletLog: prisma.catToiletLog,
    AuditLog: prisma.auditLog,
  };
  return map[name] as Delegate;
}

/** JSONで文字列になった日付を、Date に戻す */
export function reviveDates(
  row: Record<string, unknown>,
  dateFields: string[],
): Record<string, unknown> {
  const out = { ...row };
  for (const f of dateFields) {
    const v = out[f];
    if (typeof v === "string") out[f] = new Date(v);
  }
  return out;
}
