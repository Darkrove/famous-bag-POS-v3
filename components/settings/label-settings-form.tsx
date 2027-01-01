"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveLabelSettings, type LabelSettingsSource } from "@/actions/app-settings";
import { LabelSettingsFields } from "@/components/pos/label-settings-fields";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  LABEL_SETTINGS_STORAGE_KEY,
  sanitizeLabelSettings,
  type LabelSettings,
} from "@/lib/label-settings";

export function LabelSettingsForm({
  initialSettings,
  source,
  isAdmin,
}: {
  initialSettings: LabelSettings;
  source: LabelSettingsSource;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [settings, setSettings] = React.useState<LabelSettings>(initialSettings);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedSource, setSavedSource] = React.useState<LabelSettingsSource>(source);
  const dirty = JSON.stringify(settings) !== JSON.stringify(initialSettings);

  // No saved DB settings yet (or table not migrated): seed from this
  // device's previously used label size so nothing changes for the shop.
  React.useEffect(() => {
    if (source !== "none") return;
    try {
      const raw = window.localStorage.getItem(LABEL_SETTINGS_STORAGE_KEY);
      if (raw) setSettings(sanitizeLabelSettings(JSON.parse(raw) as Partial<LabelSettings>));
    } catch {
      /* keep defaults */
    }
  }, [source]);

  async function handleSave() {
    setSaving(true);
    setError(null);
    // Always cache on this device as the pre-migration fallback.
    try {
      window.localStorage.setItem(LABEL_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
    const result = await saveLabelSettings(settings);
    setSaving(false);
    if (result.status === "success") {
      setSavedSource("database");
      toast.success("Barcode label settings saved for the whole shop.");
      router.refresh();
    } else {
      setError(result.message ?? "Could not save label settings.");
      toast.error(result.message ?? "Could not save label settings.");
    }
  }

  return (
    <section className="py-8">
      <Card>
        <CardHeader>
          <CardTitle>Barcode label / sticker</CardTitle>
          <CardDescription>
            Default sticker size and print options for Product Master labels.
            Staff can still override for a single print run without changing
            these saved defaults.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isAdmin ? (
            <Alert>
              <AlertDescription>
                You can view these settings — only an admin can change them.
              </AlertDescription>
            </Alert>
          ) : savedSource === "none" ? (
            <Alert>
              <AlertDescription>
                No saved shop settings yet
                {error ? "" : " — showing this device's last used size"}.
                Save once to make it the default for everyone. (If saving
                fails, run <code>npx prisma migrate deploy</code> once first.)
              </AlertDescription>
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <LabelSettingsFields
            settings={settings}
            onChange={setSettings}
            disabled={!isAdmin || saving}
            idPrefix="settings-label"
          />
          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                className="px-4 py-2.5"
                disabled={saving || !dirty}
                onClick={() => void handleSave()}
              >
                {saving ? "Saving…" : "Save label settings"}
              </Button>
              {dirty ? (
                <Button
                  type="button"
                  variant="outline"
                  className="px-4 py-2.5"
                  disabled={saving}
                  onClick={() => setSettings(initialSettings)}
                >
                  Reset
                </Button>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {savedSource === "database"
                  ? "Saved in database — applies on every device."
                  : "Not saved in database yet — this device only."}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
