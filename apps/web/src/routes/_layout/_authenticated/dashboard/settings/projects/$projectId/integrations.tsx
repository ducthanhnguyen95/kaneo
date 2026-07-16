import { createFileRoute } from "@tanstack/react-router";
import {
  ChevronDown,
  // Temporarily hidden integration icons (GitHub, Gitea, Discord, Generic
  // Webhook, Telegram). Keep imports commented so the sections above can be
  // re-enabled later.
  // FolderGit,
  // Github,
  // MessageCircle,
  // Radio,
  // Send,
  SquareKanban,
  Webhook,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import PageTitle from "@/components/page-title";
// Temporarily hidden integration settings components. Keep imports commented
// so the corresponding sections can be re-enabled later.
// import { DiscordIntegrationSettings } from "@/components/project/discord-integration-settings";
// import { GenericWebhookIntegrationSettings } from "@/components/project/generic-webhook-integration-settings";
// import { GiteaIntegrationSettings } from "@/components/project/gitea-integration-settings";
// import { GitHubIntegrationSettings } from "@/components/project/github-integration-settings";
import { JiraIntegrationSettings } from "@/components/project/jira-integration-settings";
import { SlackIntegrationSettings } from "@/components/project/slack-integration-settings";
// import { TelegramIntegrationSettings } from "@/components/project/telegram-integration-settings";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/projects/$projectId/integrations",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();
  const { projectId } = Route.useParams();

  return (
    <>
      <PageTitle title={t("settings:projectIntegrations.pageTitle")} />
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">
            {t("settings:projectIntegrations.title")}
          </h1>
          <p className="text-muted-foreground">
            {t("settings:projectIntegrations.subtitle")}
          </p>
        </div>

        <div className="space-y-6">
          {/* Temporarily hidden: only Jira and Slack integrations are exposed.
              Keep the code here so these sections can be re-enabled later.
          <IntegrationSection
            icon={<Github className="size-4" />}
            subtitle={t("settings:projectIntegrations.githubSectionSubtitle")}
            title={t("settings:projectIntegrations.githubSectionTitle")}
          >
            <GitHubIntegrationSettings projectId={projectId} />
          </IntegrationSection>

          <IntegrationSection
            icon={<FolderGit className="size-4" />}
            subtitle={t("settings:projectIntegrations.giteaSectionSubtitle")}
            title={t("settings:projectIntegrations.giteaSectionTitle")}
          >
            <GiteaIntegrationSettings projectId={projectId} />
          </IntegrationSection>

          <IntegrationSection
            icon={<MessageCircle className="size-4" />}
            subtitle={t("settings:projectIntegrations.discordSectionSubtitle")}
            title={t("settings:projectIntegrations.discordSectionTitle")}
          >
            <DiscordIntegrationSettings projectId={projectId} />
          </IntegrationSection>

          <IntegrationSection
            icon={<Radio className="size-4" />}
            subtitle={t(
              "settings:projectIntegrations.genericWebhookSectionSubtitle",
            )}
            title={t("settings:projectIntegrations.genericWebhookSectionTitle")}
          >
            <GenericWebhookIntegrationSettings projectId={projectId} />
          </IntegrationSection>
          */}

          <IntegrationSection
            icon={<Webhook className="size-4" />}
            subtitle={t("settings:projectIntegrations.slackSectionSubtitle")}
            title={t("settings:projectIntegrations.slackSectionTitle")}
          >
            <SlackIntegrationSettings projectId={projectId} />
          </IntegrationSection>

          {/* Temporarily hidden: Telegram integration.
          <IntegrationSection
            icon={<Send className="size-4" />}
            subtitle={t("settings:projectIntegrations.telegramSectionSubtitle")}
            title={t("settings:projectIntegrations.telegramSectionTitle")}
          >
            <TelegramIntegrationSettings projectId={projectId} />
          </IntegrationSection>
          */}

          <IntegrationSection
            icon={<SquareKanban className="size-4" />}
            subtitle="Sync task status to a Jira project (one-way)"
            title="Jira"
          >
            <JiraIntegrationSettings projectId={projectId} />
          </IntegrationSection>
        </div>
      </div>
    </>
  );
}

function IntegrationSection({
  title,
  subtitle,
  icon,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    },
    [],
  );

  const handleOpenChange = (open: boolean) => {
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    if (!open) return;

    // First keep the section header visible while the panel starts expanding.
    requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
        inline: "nearest",
      });
    });

    // The panel has a 200 ms height transition. Scroll again after it finishes,
    // when the document has enough height to reveal content opened at the bottom.
    scrollTimeoutRef.current = setTimeout(() => {
      sectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
        inline: "nearest",
      });
      scrollTimeoutRef.current = null;
    }, 220);
  };

  return (
    <Collapsible
      ref={sectionRef}
      className="scroll-mt-4 rounded-xl border border-border bg-background"
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
    >
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-4 px-4 py-4 text-left">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 text-muted-foreground">{icon}</div>
          <div className="min-w-0">
            <h2 className="text-md font-medium">{title}</h2>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="border-t border-border p-4">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
