import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { CheckCircle, Trash2 } from "lucide-react";
import React from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod/v4";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  useCreateSlackIntegration,
  useDeleteSlackIntegration,
  useUpdateSlackIntegration,
} from "@/hooks/mutations/slack-integration/use-slack-integration";
import useGetSlackIntegration from "@/hooks/queries/slack-integration/use-get-slack-integration";
import { toast } from "@/lib/toast";

type SlackIntegrationFormValues = {
  webhookUrl: string;
  channelName: string;
  taskCreated: boolean;
  taskStatusChanged: boolean;
  taskPriorityChanged: boolean;
  taskTitleChanged: boolean;
  taskDescriptionChanged: boolean;
  taskCommentCreated: boolean;
  dueDateReminderTime: string;
  dueDateReminderDays: number;
  overdueWarningTime: string;
  overdueWarningDays: number;
  dailyDigestTime: string;
  dailyDigestDaysOfWeek: number[];
};

function EventToggle({
  control,
  name,
  label,
}: {
  control: ReturnType<typeof useForm<SlackIntegrationFormValues>>["control"];
  name: keyof Pick<
    SlackIntegrationFormValues,
    | "taskCreated"
    | "taskStatusChanged"
    | "taskPriorityChanged"
    | "taskTitleChanged"
    | "taskDescriptionChanged"
    | "taskCommentCreated"
  >;
  label: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="flex items-center justify-between rounded-md border px-3 py-2">
          <FormLabel className="text-sm font-medium">{label}</FormLabel>
          <FormControl>
            <Switch
              checked={Boolean(field.value)}
              onCheckedChange={field.onChange}
            />
          </FormControl>
        </FormItem>
      )}
    />
  );
}

function isValidSlackWebhookUrl(value: string): boolean {
  if (!value) return true;
  return (
    z.url().safeParse(value).success &&
    /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/i.test(
      value,
    )
  );
}

export function SlackIntegrationSettings({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const schema = React.useMemo(
    () =>
      z.object({
        webhookUrl: z.string(),
        channelName: z.string(),
        taskCreated: z.boolean(),
        taskStatusChanged: z.boolean(),
        taskPriorityChanged: z.boolean(),
        taskTitleChanged: z.boolean(),
        taskDescriptionChanged: z.boolean(),
        taskCommentCreated: z.boolean(),
        dueDateReminderTime: z.string(),
        dueDateReminderDays: z.number().min(0),
        overdueWarningTime: z.string(),
        overdueWarningDays: z.number().min(0),
        dailyDigestTime: z.string(),
        dailyDigestDaysOfWeek: z.array(z.number()),
      }),
    [],
  );

  const { data: integration, isLoading } = useGetSlackIntegration(projectId);
  const { mutateAsync: createIntegration, isPending: isCreating } =
    useCreateSlackIntegration();
  const { mutateAsync: updateIntegration, isPending: isUpdating } =
    useUpdateSlackIntegration();
  const { mutateAsync: deleteIntegration, isPending: isDeleting } =
    useDeleteSlackIntegration();
  const normalizedValues = React.useMemo<SlackIntegrationFormValues>(
    () => ({
      webhookUrl: "",
      channelName: integration?.channelName ?? "",
      taskCreated: integration?.events?.taskCreated ?? true,
      taskStatusChanged: integration?.events?.taskStatusChanged ?? true,
      taskPriorityChanged: integration?.events?.taskPriorityChanged ?? false,
      taskTitleChanged: integration?.events?.taskTitleChanged ?? false,
      taskDescriptionChanged:
        integration?.events?.taskDescriptionChanged ?? false,
      taskCommentCreated: integration?.events?.taskCommentCreated ?? true,
      dueDateReminderTime: integration?.dueDateReminderTime ?? "00:05",
      dueDateReminderDays: integration?.dueDateReminderDays ?? 3,
      overdueWarningTime: integration?.overdueWarningTime ?? "06:00",
      overdueWarningDays: integration?.overdueWarningDays ?? 1,
      dailyDigestTime: integration?.dailyDigestTime ?? "09:00",
      dailyDigestDaysOfWeek: integration?.dailyDigestDaysOfWeek ?? [
        1, 2, 3, 4, 5,
      ],
    }),
    [integration],
  );

  const form = useForm<SlackIntegrationFormValues>({
    resolver: standardSchemaResolver(schema),
    defaultValues: {
      webhookUrl: "",
      channelName: "",
      taskCreated: true,
      taskStatusChanged: true,
      taskPriorityChanged: false,
      taskTitleChanged: false,
      taskDescriptionChanged: false,
      taskCommentCreated: true,
      dueDateReminderTime: "00:05",
      dueDateReminderDays: 3,
      overdueWarningTime: "06:00",
      overdueWarningDays: 1,
      dailyDigestTime: "09:00",
      dailyDigestDaysOfWeek: [1, 2, 3, 4, 5],
    },
  });
  const formRef = React.useRef<HTMLFormElement>(null);
  const { reset } = form;
  const lastResetKeyRef = React.useRef<string | null>(null);
  const resetKey = `${projectId}:${integration?.id ?? "none"}`;

  React.useEffect(() => {
    if (form.formState.isDirty && lastResetKeyRef.current === resetKey) {
      return;
    }

    reset(normalizedValues);
    lastResetKeyRef.current = resetKey;
  }, [form.formState.isDirty, normalizedValues, reset, resetKey]);

  const isConnected = Boolean(integration?.webhookConfigured);
  const isBusy = isCreating || isUpdating || isDeleting;

  const scrollToField = React.useCallback(
    (name: keyof SlackIntegrationFormValues) => {
      requestAnimationFrame(() => {
        const field = formRef.current?.elements.namedItem(name);
        if (!(field instanceof HTMLElement)) return;

        field.focus({ preventScroll: true });
        field.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest",
        });
      });
    },
    [],
  );

  const onSubmit = async (values: SlackIntegrationFormValues) => {
    try {
      const trimmedWebhookUrl = values.webhookUrl.trim();
      const events = {
        taskCreated: values.taskCreated,
        taskStatusChanged: values.taskStatusChanged,
        taskPriorityChanged: values.taskPriorityChanged,
        taskTitleChanged: values.taskTitleChanged,
        taskDescriptionChanged: values.taskDescriptionChanged,
        taskCommentCreated: values.taskCommentCreated,
      };

      if (!isConnected) {
        if (!isValidSlackWebhookUrl(trimmedWebhookUrl) || !trimmedWebhookUrl) {
          form.setError("webhookUrl", {
            message: t("settings:slackIntegration.validation.webhookInvalid"),
          });
          scrollToField("webhookUrl");
          return;
        }

        await createIntegration({
          projectId,
          data: {
            webhookUrl: trimmedWebhookUrl || undefined,
            channelName: values.channelName?.trim() || undefined,
            events,
            dueDateReminderTime: values.dueDateReminderTime,
            dueDateReminderDays: values.dueDateReminderDays,
            overdueWarningTime: values.overdueWarningTime,
            overdueWarningDays: values.overdueWarningDays,
            dailyDigestTime: values.dailyDigestTime,
            dailyDigestDaysOfWeek: values.dailyDigestDaysOfWeek,
          },
        });
      } else {
        if (trimmedWebhookUrl && !isValidSlackWebhookUrl(trimmedWebhookUrl)) {
          form.setError("webhookUrl", {
            message: t("settings:slackIntegration.validation.webhookInvalid"),
          });
          scrollToField("webhookUrl");
          return;
        }

        await updateIntegration({
          projectId,
          json: {
            webhookUrl: trimmedWebhookUrl || undefined,
            channelName: values.channelName || undefined,
            events,
            dueDateReminderTime: values.dueDateReminderTime,
            dueDateReminderDays: values.dueDateReminderDays,
            overdueWarningTime: values.overdueWarningTime,
            overdueWarningDays: values.overdueWarningDays,
            dailyDigestTime: values.dailyDigestTime,
            dailyDigestDaysOfWeek: values.dailyDigestDaysOfWeek,
          },
        });
      }

      form.reset({
        ...values,
        webhookUrl: trimmedWebhookUrl,
      });
      toast.success(t("settings:slackIntegration.toast.saved"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:slackIntegration.toast.saveError"),
      );
    }
  };

  const handleToggleActive = async (checked: boolean) => {
    try {
      await updateIntegration({
        projectId,
        json: { isActive: checked },
      });
      toast.success(
        checked
          ? t("settings:slackIntegration.toast.enabled")
          : t("settings:slackIntegration.toast.disabled"),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:slackIntegration.toast.updateError"),
      );
    }
  };

  const handleDelete = async () => {
    try {
      await deleteIntegration(projectId);
      form.reset({
        webhookUrl: "",
        channelName: "",
        taskCreated: true,
        taskStatusChanged: true,
        taskPriorityChanged: false,
        taskTitleChanged: false,
        taskDescriptionChanged: false,
        taskCommentCreated: true,
        dueDateReminderTime: "00:05",
        dueDateReminderDays: 3,
        overdueWarningTime: "06:00",
        overdueWarningDays: 1,
        dailyDigestTime: "09:00",
        dailyDigestDaysOfWeek: [1, 2, 3, 4, 5],
      });
      toast.success(t("settings:slackIntegration.toast.removed"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:slackIntegration.toast.removeError"),
      );
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
          <div className="h-4 w-40 animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
        </div>
        <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
          <div className="h-4 w-40 animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
          <div className="h-10 w-full animate-pulse rounded bg-muted" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Form {...form}>
        <form
          ref={formRef}
          className="space-y-4"
          onSubmit={form.handleSubmit(onSubmit, (errors) => {
            const firstInvalidField = Object.keys(errors)[0] as
              | keyof SlackIntegrationFormValues
              | undefined;
            if (firstInvalidField) scrollToField(firstInvalidField);
          })}
        >
          <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-medium">
                    {t("settings:slackIntegration.connectionTitle")}
                  </h3>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("settings:slackIntegration.connectionHint")}
                </p>
              </div>

              <div className="flex items-center gap-3">
                {isConnected && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle className="size-4 text-green-600" />
                    <span>
                      {integration?.isActive
                        ? t("settings:slackIntegration.connected")
                        : t("settings:slackIntegration.paused")}
                    </span>
                  </div>
                )}
                <Switch
                  checked={integration?.isActive ?? false}
                  disabled={!isConnected || isBusy}
                  onCheckedChange={handleToggleActive}
                />
              </div>
            </div>

            <FormField
              control={form.control}
              name="webhookUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t("settings:slackIntegration.webhookLabel")}
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      autoComplete="off"
                      placeholder={t(
                        "settings:slackIntegration.webhookPlaceholder",
                      )}
                      type="url"
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t("settings:slackIntegration.webhookHint")}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="channelName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t("settings:slackIntegration.channelLabel")}
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder={t(
                        "settings:slackIntegration.channelPlaceholder",
                      )}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t("settings:slackIntegration.channelHint")}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="space-y-3 rounded-md border border-border bg-sidebar p-4">
            <div>
              <h3 className="font-medium">
                {t("settings:slackIntegration.eventsTitle")}
              </h3>
              <p className="text-sm text-muted-foreground">
                {t("settings:slackIntegration.eventsHint")}
              </p>
            </div>

            <EventToggle
              control={form.control}
              label={t("settings:slackIntegration.events.taskCreated")}
              name="taskCreated"
            />
            <EventToggle
              control={form.control}
              label={t("settings:slackIntegration.events.taskStatusChanged")}
              name="taskStatusChanged"
            />
            <EventToggle
              control={form.control}
              label={t("settings:slackIntegration.events.taskPriorityChanged")}
              name="taskPriorityChanged"
            />
            <EventToggle
              control={form.control}
              label={t("settings:slackIntegration.events.taskTitleChanged")}
              name="taskTitleChanged"
            />
            <EventToggle
              control={form.control}
              label={t(
                "settings:slackIntegration.events.taskDescriptionChanged",
              )}
              name="taskDescriptionChanged"
            />
            <EventToggle
              control={form.control}
              label={t("settings:slackIntegration.events.taskCommentCreated")}
              name="taskCommentCreated"
            />
          </div>

          <div className="space-y-4 rounded-md border border-border bg-sidebar p-4">
            <div>
              <h3 className="font-medium text-foreground">
                Automated Reminders & Digests
              </h3>
              <p className="text-sm text-muted-foreground">
                Configure scheduled times for task due dates, overdue warnings,
                and daily summaries.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="dueDateReminderTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Due Date Reminder Time</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="dueDateReminderDays"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Days Before Due Date</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        {...field}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="overdueWarningTime"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Overdue Warning Time</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="overdueWarningDays"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Overdue Warning Days</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        {...field}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="dailyDigestTime"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Daily Digest Time</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="dailyDigestDaysOfWeek"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Daily Digest Days of Week</FormLabel>
                    <FormControl>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {[
                          { label: "Mon", value: 1 },
                          { label: "Tue", value: 2 },
                          { label: "Wed", value: 3 },
                          { label: "Thu", value: 4 },
                          { label: "Fri", value: 5 },
                          { label: "Sat", value: 6 },
                          { label: "Sun", value: 0 },
                        ].map((day) => {
                          const isSelected = (field.value || []).includes(
                            day.value,
                          );
                          return (
                            <button
                              key={day.value}
                              type="button"
                              className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-all ${
                                isSelected
                                  ? "bg-primary text-primary-foreground border-primary shadow-sm scale-105"
                                  : "bg-muted text-muted-foreground border-border hover:bg-accent"
                              }`}
                              onClick={() => {
                                const current = field.value || [];
                                const next = isSelected
                                  ? current.filter(
                                      (v: number) => v !== day.value,
                                    )
                                  : [...current, day.value];
                                field.onChange(next);
                              }}
                            >
                              {day.label}
                            </button>
                          );
                        })}
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button disabled={isBusy} type="submit">
              {isConnected
                ? t("settings:slackIntegration.saveChanges")
                : t("settings:slackIntegration.connect")}
            </Button>
            {isConnected && (
              <Button
                disabled={isBusy}
                onClick={handleDelete}
                type="button"
                variant="outline"
              >
                <Trash2 className="size-4" />
                {t("settings:slackIntegration.disconnect")}
              </Button>
            )}
          </div>
        </form>
      </Form>
    </div>
  );
}
