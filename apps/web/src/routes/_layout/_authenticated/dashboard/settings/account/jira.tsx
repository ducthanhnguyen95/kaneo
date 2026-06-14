import { createFileRoute } from "@tanstack/react-router";
import { JiraCredentialSettings } from "@/components/account/jira-credential-settings";
import PageTitle from "@/components/page-title";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/account/jira",
)({
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <>
      <PageTitle title="Jira" />
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Jira</h1>
          <p className="text-muted-foreground">
            Connect your Jira account so your changes sync under your own
            identity.
          </p>
        </div>

        <JiraCredentialSettings />
      </div>
    </>
  );
}
