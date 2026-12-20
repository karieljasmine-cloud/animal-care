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

export async function createDailyRecord(formData: FormData) {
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
  const existing = await prisma.dailyRecord.findFirst({
    where: { animalId, recordDate, timeOfDay },
    orderBy: { createdAt: "asc" },
  });

  if (existing) {
    await prisma.dailyRecord.update({
      where: { id: existing.id },
      data: {
        energyLevel: energyLevel ?? existing.energyLevel,
        appetite: appetite ?? existing.appetite,
        foodAmount: foodAmount ?? existing.foodAmount,
        brushing: care.brushing || existing.brushing,
        nailTrimming: care.nailTrimming || existing.nailTrimming,
        trimming: care.trimming || existing.trimming,
        shampoo: care.shampoo || existing.shampoo,
        earCleaning: care.earCleaning || existing.earCleaning,
        inHeat: inHeat || existing.inHeat,
        injury: injury ?? existing.injury,
        injuryPhotoUrl: injuryPhotoUrl ?? existing.injuryPhotoUrl,
        notes: notes ?? existing.notes,
      },
    });
  } else {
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
  }

  updateTag("daily-records");
  revalidatePath("/daily-records");
  revalidatePath(`/animals/${animalId}`);
  redirect(`/daily-records?animalId=${animalId}`);
}

export async function updateDailyRecord(id: string, formData: FormData) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const existing = await prisma.dailyRecord.findUnique({ where: { id } });
  if (!existing) throw new Error("Record not found");

  const injuryFile = formData.get("injuryPhoto") as File;
  const injuryPhotoUrl = (await savePhoto(injuryFile, "injury")) ?? existing.injuryPhotoUrl;

  await prisma.dailyRecord.update({
    where: { id },
    data: {
      recordDate: new Date(formData.get("recordDate") as string),
      timeOfDay: (formData.get("timeOfDay") as string) || null,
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
    },
  });

  updateTag("daily-records");
  revalidatePath("/daily-records");
  redirect(`/daily-records?animalId=${existing.animalId}`);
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
  } else {
    return {
      stoolCondition: null,
      urineAmount: null,
      stoolStaffName: null,
      urineStaffName: null,
      recordId: "",
    };
  }
}
