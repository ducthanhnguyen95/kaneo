import { CheckCircle } from "lucide-react";
import React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useUpdateNotificationPreferences } from "@/hooks/mutations/notification-preferences/use-notification-preferences";
import useGetNotificationPreferences from "@/hooks/queries/notification-preferences/use-get-notification-preferences";

type GlobalChannelPrefsState = {
  emailEnabled: boolean;
  ntfy: { enabled: boolean; serverUrl: string; topic: string; token: string };
  gotify: { enabled: boolean; serverUrl: string; token: string };
  webhook: { enabled: boolean; url: string; secret: string };
};

function createDefaultGlobalChannelPrefs(): GlobalChannelPrefsState {
  return {
    emailEnabled: false,
    ntfy: { enabled: false, serverUrl: "", topic: "", token: "" },
    gotify: { enabled: false, serverUrl: "", token: "" },
    webhook: { enabled: false, url: "", secret: "" },
  };
}

function ChannelCard({
  actions,
  channel,
  children,
  description,
  headerRight,
  title,
}: {
  channel: "email" | "gotify" | "ntfy" | "webhook";
  title: React.ReactNode;
  description: React.ReactNode;
  headerRight: React.ReactNode;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div
      className="space-y-4 rounded-md border border-border bg-sidebar p-4"
      data-channel={channel}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-medium">{title}</h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {headerRight}
      </div>
      {children}
      {actions}
    </div>
  );
}

export function NotificationPreferencesSettings() {
  const { t } = useTranslation();
  const { data: preferences, isLoading } = useGetNotificationPreferences();
  const { mutateAsync: updatePreferences, isPending: isSavingPreferences } =
    useUpdateNotificationPreferences();

  const [globalPrefs, setGlobalPrefs] = React.useState<GlobalChannelPrefsState>(
    createDefaultGlobalChannelPrefs,
  );

  React.useEffect(() => {
    if (!preferences) return;
    setGlobalPrefs({
      emailEnabled: preferences.emailEnabled,
      ntfy: {
        enabled: preferences.ntfyEnabled,
        serverUrl: preferences.ntfyServerUrl ?? "",
        topic: preferences.ntfyTopic ?? "",
        token: "",
      },
      gotify: {
        enabled: preferences.gotifyEnabled,
        serverUrl: preferences.gotifyServerUrl ?? "",
        token: "",
      },
      webhook: {
        enabled: preferences.webhookEnabled,
        url: preferences.webhookUrl ?? "",
        secret: "",
      },
    });
  }, [preferences]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-md bg-muted" />
        <div className="h-24 animate-pulse rounded-md bg-muted" />
        <div className="h-48 animate-pulse rounded-md bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <ChannelCard
        actions={
          <div className="flex gap-2">
            <Button
              disabled={isSavingPreferences || !preferences?.emailAddress}
              onClick={async () => {
                await updatePreferences({
                  emailEnabled: globalPrefs.emailEnabled,
                });
              }}
              type="button"
            >
              {t("settings:notificationsPage.saveChanges")}
            </Button>
          </div>
        }
        channel="email"
        description={t("settings:notificationsPage.emailDescription")}
        headerRight={
          <div className="flex items-center gap-3">
            {preferences?.emailEnabled ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle className="size-4 text-green-600" />
                <span>{t("settings:notificationsPage.statusConnected")}</span>
              </div>
            ) : null}
            <Switch
              checked={globalPrefs.emailEnabled}
              disabled={isSavingPreferences || !preferences?.emailAddress}
              onCheckedChange={(checked) =>
                setGlobalPrefs((prev) => ({ ...prev, emailEnabled: checked }))
              }
            />
          </div>
        }
        title={t("settings:notificationsPage.emailTitle")}
      >
        <div className="space-y-1">
          <Label className="text-sm font-medium">
            {t("settings:notificationsPage.accountEmailLabel")}
          </Label>
          <Input
            disabled
            readOnly
            value={
              preferences?.emailAddress ??
              t("settings:notificationsPage.accountEmailNoAddress")
            }
          />
          <p className="text-xs text-muted-foreground">
            {t("settings:notificationsPage.accountEmailHint")}
          </p>
        </div>
      </ChannelCard>
    </div>
  );
}
