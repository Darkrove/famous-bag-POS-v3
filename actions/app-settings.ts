"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import {
  LABEL_SETTINGS_DB_KEY,
  sanitizeLabelSettings,
  type LabelSettings,
} from "@/lib/label-settings";

export type LabelSettingsSource = "database" | "none";

export interface LabelSettingsResult {
  status: "success" | "error";
  message?: string;
  settings: LabelSettings;
  /** "none" = no saved row yet, or app_settings table not migrated yet. */
  source: LabelSettingsSource;
}

/**
 * Saved barcode label defaults for the whole shop. Any signed-in user may
 * read (staff print labels); only ADMIN may save. Before the app_settings
 * migration runs this returns defaults with source "none" so the UI can
 * fall back to device localStorage instead of breaking.
 */
export async function getLabelSettings(): Promise<LabelSettingsResult> {
  const session = await auth();
  if (!session?.user)
    return {
      status: "error",
      message: "You must be signed in.",
      settings: sanitizeLabelSettings(null),
      source: "none",
    };
  try {
    const row = await db.appSetting.findUnique({
      where: { key: LABEL_SETTINGS_DB_KEY },
    });
    if (!row)
      return { status: "success", settings: sanitizeLabelSettings(null), source: "none" };
    return {
      status: "success",
      settings: sanitizeLabelSettings(JSON.parse(row.value) as Partial<LabelSettings>),
      source: "database",
    };
  } catch {
    // Table missing (migration not run yet) or bad JSON — safe fallback.
    return { status: "success", settings: sanitizeLabelSettings(null), source: "none" };
  }
}

export async function saveLabelSettings(
  input: LabelSettings,
): Promise<LabelSettingsResult> {
  const session = await auth();
  const settings = sanitizeLabelSettings(input);
  if (!session?.user?.id)
    return { status: "error", message: "You must be signed in.", settings, source: "none" };
  // Re-check role in DB — session role can be stale after a role change.
  const me = await db.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  }).catch(() => null);
  if (me?.role !== "ADMIN")
    return {
      status: "error",
      message: "Only an admin can change shop label settings.",
      settings,
      source: "none",
    };
  try {
    await db.appSetting.upsert({
      where: { key: LABEL_SETTINGS_DB_KEY },
      create: {
        key: LABEL_SETTINGS_DB_KEY,
        value: JSON.stringify(settings),
        updatedBy: session.user.email ?? session.user.id,
      },
      update: {
        value: JSON.stringify(settings),
        updatedBy: session.user.email ?? session.user.id,
      },
    });
  } catch {
    return {
      status: "error",
      message:
        "Could not save — run `npx prisma migrate deploy` once to create the app_settings table, then save again. Settings are kept on this device meanwhile.",
      settings,
      source: "none",
    };
  }
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/product-master");
  return { status: "success", settings, source: "database" };
}
