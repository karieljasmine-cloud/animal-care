"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

async function savePhoto(file: File, prefix: string): Promise<string | null> {
  if (!file || file.size === 0) return null;
  if (!process.env.CLOUDINARY_CLOUD_NAME) return null;

  const buffer = Buffer.from(await file.arrayBuffer());

  return new Promise((resolve) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "animal-care", public_id: `${prefix}-${Date.now()}` },
      (error, result) => {
        if (error) { console.error(error); resolve(null); }
        else resolve(result?.secure_url ?? null);
      }
    );
    stream.end(buffer);
  });
}

/** フォームに出す案内。問題なく保存できたときは null（そのまま一覧へ移動する） */
export type DailyRecordFormState = {
  message: string;
  conflictId?: string;
  /** 送られてきた入力内容。React がフォームを初期値に戻すので、これで復元する */
  values?: Record<string, string>;
  /** 描き直しの目印。毎回変わるので、フォームが作り直されて上の値が入る */
  attempt: number;
} | null;

/** 保存できなかったときに復元する項目 */
const KEEP_FIELDS = [
  "animalId", "recordDate", "timeOfDay",
  "energyLevel", "appetite", "foodAmount",
  "brushing", "nailTrimming", "trimming", "shampoo", "earCleaning", "inHeat",
  "injury", "notes",
] as const;

function keptValues(formData: FormData): Record<string, string> {
  const v: Record<string, string> = {};
  for (const k of KEEP_FIELDS) {
    const raw = formData.get(k);
    if (typeof raw === "string") v[k] = raw;
  }
  return v;
}

/** 同じ枠がすでにある、とデータベースが弾いたときのエラーか */
function isDuplicateError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

/** 書き足しの対象になる項目（空欄は既存の値を消さない／チェックは足し算） */
type Mergeable = {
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

export async function createDailyRecord(
  _prevState: DailyRecordFormState,
  formData: FormData
): Promise<DailyRecordFormState> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const injuryFile = formData.get("injuryPhoto") as File;
  const injuryPhotoUrl = await savePhoto(injuryFile, "injury");

  const animalId = formData.get("animalId") as string;
  const recordDate = new Date(formData.get("recordDate") as string);
  const timeOfDay = (formData.get("timeOfDay") as string) || null;

  const energyLevel = formData.get("energyLevel")
    ? parseInt(formData.get("energyLevel") as string)
    : null;
  const appetite = (formData.get("appetite") as string) || null;
  const foodAmount = (formData.get("foodAmount") as string) || null;
  const injury = (formData.get("injury") as string) || null;
  const notes = (formData.get("notes") as string) || null;
  const care = {
    brushing: formData.get("brushing") === "on",
    nailTrimming: formData.get("nailTrimming") === "on",
    trimming: formData.get("trimming") === "on",
    shampoo: formData.get("shampoo") === "on",
    earCleaning: formData.get("earCleaning") === "on",
  };
  const inHeat = formData.get("inHeat") === "on";

  // 同じ個体・同じ記録日・同じ時間帯の記録がすでにあれば、新しく作らずそこに書き足す。
  // 排泄チェック表から作られた記録（便・尿だけ）と、このフォームからの記録が
  // 二重になるのを防ぐため。空欄の項目は既存の値を消さない（チェックは足し算）。
  const mergeInto = (r: Mergeable) => ({
    energyLevel: energyLevel ?? r.energyLevel,
    appetite: appetite ?? r.appetite,
    foodAmount: foodAmount ?? r.foodAmount,
    brushing: care.brushing || r.brushing,
    nailTrimming: care.nailTrimming || r.nailTrimming,
    trimming: care.trimming || r.trimming,
    shampoo: care.shampoo || r.shampoo,
    earCleaning: care.earCleaning || r.earCleaning,
    inHeat: inHeat || r.inHeat,
    injury: injury ?? r.injury,
    injuryPhotoUrl: injuryPhotoUrl ?? r.injuryPhotoUrl,
    notes: notes ?? r.notes,
  });

  const existing = await prisma.dailyRecord.findFirst({
    where: { animalId, recordDate, timeOfDay },
    orderBy: { createdAt: "asc" },
  });

  if (existing) {
    await prisma.dailyRecord.update({
      where: { id: existing.id },
      data: mergeInto(existing),
    });
  } else {
    try {
      await prisma.dailyRecord.create({
        data: {
          animalId,
          recordDate,
          timeOfDay,
          staffId: session.user.id!,
          energyLevel,
          appetite,
          foodAmount,
          ...care,
          inHeat,
          injury,
          injuryPhotoUrl,
          notes,
        },
      });
    } catch (e) {
      if (!isDuplicateError(e)) throw e;
      // ほとんど同時に別の人が同じ枠を作った場合。できた記録に書き足して、
      // スタッフにはエラーを見せずに普通に保存できたことにする。
      const made = await prisma.dailyRecord.findFirst({
        where: { animalId, recordDate, timeOfDay },
        orderBy: { createdAt: "asc" },
      });
      if (!made) throw e;
      await prisma.dailyRecord.update({ where: { id: made.id }, data: mergeInto(made) });
    }
  }

  updateTag("daily-records");
  revalidatePath("/daily-records");
  revalidatePath(`/animals/${animalId}`);
  redirect(`/daily-records?animalId=${animalId}`);
}

export async function updateDailyRecord(
  id: string,
  _prevState: DailyRecordFormState,
  formData: FormData
): Promise<DailyRecordFormState> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const existing = await prisma.dailyRecord.findUnique({ where: { id } });
  if (!existing) throw new Error("Record not found");

  const dateStr = formData.get("recordDate") as string;
  const recordDate = new Date(dateStr);
  const timeOfDay = (formData.get("timeOfDay") as string) || null;
  // 個体も直せるようにする（記録する子を間違えたときに後から直せなかった）
  const animalId = (formData.get("animalId") as string) || existing.animalId;

  // 移した先にすでに記録があるなら、重複を作らずに知らせる。
  // 入力内容はフォームに残るので、そのまま別の日時を選び直せる。
  const clash = await prisma.dailyRecord.findFirst({
    where: { animalId, recordDate, timeOfDay, id: { not: id } },
    select: { id: true, animal: { select: { name: true } } },
  });
  if (clash) {
    const [, m, d] = dateStr.split("-");
    const when = `${Number(m)}月${Number(d)}日の${timeOfDay === "PM" ? "夜" : "朝"}`;
    // 写真だけは仕組み上そのままにできないので、選んでいた場合だけ案内する
    const photo = formData.get("injuryPhoto");
    const hadPhoto = photo instanceof File && photo.size > 0;
    return {
      message:
        `${clash.animal.name} の ${when} には、すでに記録があります。入力した内容はそのまま残っているので、` +
        `別の日時を選び直すか、すでにある記録の方を直してください。` +
        (hadPhoto ? "（怪我の写真だけは、もう一度選んでください）" : ""),
      conflictId: clash.id,
      values: keptValues(formData),
      attempt: (_prevState?.attempt ?? 0) + 1,
    };
  }

  const injuryFile = formData.get("injuryPhoto") as File;
  const injuryPhotoUrl = (await savePhoto(injuryFile, "injury")) ?? existing.injuryPhotoUrl;

  const data = {
    animalId,
    recordDate,
    timeOfDay,
    energyLevel: formData.get("energyLevel") ? parseInt(formData.get("energyLevel") as string) : null,
      appetite: (formData.get("appetite") as string) || null,
      foodAmount: (formData.get("foodAmount") as string) || null,
      brushing: formData.get("brushing") === "on",
      nailTrimming: formData.get("nailTrimming") === "on",
      trimming: formData.get("trimming") === "on",
      shampoo: formData.get("shampoo") === "on",
      earCleaning: formData.get("earCleaning") === "on",
      inHeat: formData.get("inHeat") === "on",
      injury: (formData.get("injury") as string) || null,
    injuryPhotoUrl,
    notes: (formData.get("notes") as string) || null,
  };

  try {
    await prisma.dailyRecord.update({ where: { id }, data });
  } catch (e) {
    if (!isDuplicateError(e)) throw e;
    // 上で調べた後、保存するまでの間に誰かが同じ枠を作った場合
    return {
      message: "ちょうど今、同じ日・同じ時間帯に別の記録が作られました。入力した内容はそのまま残っているので、別の日時を選び直すか、すでにある記録の方を直してください。",
      values: keptValues(formData),
      attempt: (_prevState?.attempt ?? 0) + 1,
    };
  }

  updateTag("daily-records");
  revalidatePath("/daily-records");
  redirect(`/daily-records?animalId=${animalId}`);
}

export async function clearDailyRecordEvent(
  dailyRecordId: string,
  eventType: "care" | "injury" | "inHeat" | "health"
): Promise<void> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const dataMap = {
    care: { brushing: false, nailTrimming: false, trimming: false, shampoo: false, earCleaning: false },
    injury: { injury: null, injuryPhotoUrl: null },
    inHeat: { inHeat: false },
    health: { energyLevel: null, appetite: null, foodAmount: null, notes: null },
  };

  await prisma.dailyRecord.update({
    where: { id: dailyRecordId },
    data: dataMap[eventType],
  });

  updateTag("daily-records");
  revalidatePath("/events");
  revalidatePath("/daily-records");
}

export async function quickUpdateExcretion(
  animalId: string,
  dateStr: string,
  timeOfDay: string,
  field: "stool" | "urine",
  newValue: string | null
): Promise<{
  stoolCondition: string | null;
  urineAmount: string | null;
  stoolStaffName: string | null;
  urineStaffName: string | null;
  recordId: string;
}> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const recordDate = new Date(dateStr);

  // 誰が入れたかを便・尿それぞれに控える（値を消すときは記入者も消す）
  const me = session.user as { id?: string; name?: string | null };
  const staffId = newValue === null ? null : (me.id ?? null);
  const staffName = newValue === null ? null : (me.name ?? null);
  const staffData =
    field === "stool"
      ? { stoolStaffId: staffId, stoolStaffName: staffName }
      : { urineStaffId: staffId, urineStaffName: staffName };

  // 同じ枠に記録が複数ある場合（過去に作られてしまった重複）、便・尿が入っている記録を
  // 優先して書き換える。並び順を指定しないと毎回別の記録を書き換えてしまい、
  // 表の表示が入れ替わる原因になる。
  const candidates = await prisma.dailyRecord.findMany({
    where: { animalId, recordDate, timeOfDay },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      stoolCondition: true,
      urineAmount: true,
      stoolStaffName: true,
      urineStaffName: true,
      staff: { select: { name: true } },
    },
  });
  type Row = {
    id: string;
    stoolCondition: string | null;
    urineAmount: string | null;
    stoolStaffName: string | null;
    urineStaffName: string | null;
    staff: { name: string };
  };
  const valueOf = (r: Row) => (field === "stool" ? r.stoolCondition : r.urineAmount);

  // 表は「新しい方の、値が入っている記録」を表示するので、書き換え先も同じ記録を選ぶ。
  // そうしないと、表示されているのとは別の記録を書き換えてしまい「変えたのに戻る」が起きる。
  const existing =
    [...candidates].reverse().find((r) => valueOf(r) !== null) ??
    candidates.find((r) => r.stoolCondition !== null || r.urineAmount !== null) ??
    candidates[0] ??
    null;

  if (existing) {
    // 「未記録」に戻すときは、同じ枠の記録すべてから消さないと古い値が残って見えてしまう
    const clearAll = newValue === null && candidates.length > 1;
    const valueData = field === "stool" ? { stoolCondition: newValue } : { urineAmount: newValue };

    if (clearAll) {
      await prisma.dailyRecord.updateMany({
        where: { animalId, recordDate, timeOfDay },
        data: { ...valueData, ...staffData },
      });
    } else {
      await prisma.dailyRecord.update({
        where: { id: existing.id },
        data: { ...valueData, ...staffData },
      });
    }

    // 表と同じ合体ルール（新しい方の、入っている値を採用）で、この枠の最終的な値を返す
    const apply = (r: Row): Row => {
      if (!clearAll && r.id !== existing.id) return r;
      const v = clearAll ? null : newValue;
      const who = v === null ? null : staffName;
      return field === "stool"
        ? { ...r, stoolCondition: v, stoolStaffName: who }
        : { ...r, urineAmount: v, urineStaffName: who };
    };
    const after = candidates.map(apply).reverse();
    const pickedStool = after.find((r) => r.stoolCondition !== null);
    const pickedUrine = after.find((r) => r.urineAmount !== null);

    // 他のスタッフの画面と再読み込み後にも反映させるため、キャッシュを即時破棄する
    updateTag("daily-records");
    return {
      stoolCondition: pickedStool?.stoolCondition ?? null,
      urineAmount: pickedUrine?.urineAmount ?? null,
      // 便・尿の記入者。古い記録には入っていないので、その記録を作った人で代用する
      stoolStaffName: pickedStool ? (pickedStool.stoolStaffName ?? pickedStool.staff.name) : null,
      urineStaffName: pickedUrine ? (pickedUrine.urineStaffName ?? pickedUrine.staff.name) : null,
      recordId: existing.id,
    };
  } else if (newValue !== null) {
    try {
      return await createExcretionRecord();
    } catch (e) {
      if (!isDuplicateError(e)) throw e;
      // ほとんど同時に他の人が同じ枠を作った場合。できた記録に入れ直す。
      const made = await prisma.dailyRecord.findFirst({
        where: { animalId, recordDate, timeOfDay },
        orderBy: { createdAt: "asc" },
        select: { id: true, stoolCondition: true, urineAmount: true, stoolStaffName: true, urineStaffName: true },
      });
      if (!made) throw e;
      await prisma.dailyRecord.update({
        where: { id: made.id },
        data: {
          ...(field === "stool" ? { stoolCondition: newValue } : { urineAmount: newValue }),
          ...staffData,
        },
      });
      updateTag("daily-records");
      return {
        stoolCondition: field === "stool" ? newValue : made.stoolCondition,
        urineAmount: field === "urine" ? newValue : made.urineAmount,
        stoolStaffName: field === "stool" ? staffName : made.stoolStaffName,
        urineStaffName: field === "urine" ? staffName : made.urineStaffName,
        recordId: made.id,
      };
    }
  } else {
    return {
      stoolCondition: null,
      urineAmount: null,
      stoolStaffName: null,
      urineStaffName: null,
      recordId: "",
    };
  }

  async function createExcretionRecord() {
    const created = await prisma.dailyRecord.create({
      data: {
        animalId,
        recordDate,
        timeOfDay,
        staffId: me.id!,
        stoolCondition: field === "stool" ? newValue : null,
        urineAmount: field === "urine" ? newValue : null,
        ...staffData,
        brushing: false,
        nailTrimming: false,
        trimming: false,
        shampoo: false,
        earCleaning: false,
        inHeat: false,
      },
      select: {
        id: true,
        stoolCondition: true,
        urineAmount: true,
        stoolStaffName: true,
        urineStaffName: true,
      },
    });
    updateTag("daily-records");
    return {
      stoolCondition: created.stoolCondition,
      urineAmount: created.urineAmount,
      stoolStaffName: created.stoolStaffName,
      urineStaffName: created.urineStaffName,
      recordId: created.id,
    };
  }
}
