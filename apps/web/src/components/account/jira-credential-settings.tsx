import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDeleteJiraCredential } from "@/hooks/mutations/jira/use-delete-jira-credential";
import { useSaveJiraCredential } from "@/hooks/mutations/jira/use-save-jira-credential";
import useGetJiraCredentialStatus from "@/hooks/queries/jira/use-get-jira-credential-status";

export function JiraCredentialSettings() {
  const { data: status, isLoading } = useGetJiraCredentialStatus();
  const saveMutation = useSaveJiraCredential();
  const deleteMutation = useDeleteJiraCredential();

  const [siteUrl, setSiteUrl] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [apiToken, setApiToken] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    saveMutation.mutate(
      { siteUrl, jiraEmail, apiToken },
      {
        onSuccess: () => {
          setApiToken("");
        },
      },
    );
  };

  const connected = status?.connected ?? false;
  const isValid = status?.isValid ?? false;
  const isValidating = connected && !isValid && !status?.lastError;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Jira Connection</CardTitle>
        <CardDescription>
          Connect your personal Jira account with an API token. Your token is
          encrypted and never shown again. Syncing always runs under your own
          Jira identity.
        </CardDescription>
      </CardHeader>

      <CardPanel className="space-y-6">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading connection status...
          </div>
        ) : (
          <>
            {connected && (
              <div className="rounded-md border border-border bg-sidebar p-3 text-sm">
                {isValid ? (
                  <div className="flex items-center gap-2 text-green-600 dark:text-green-500">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      Connected as{" "}
                      <span className="font-medium">
                        {status?.displayName || status?.jiraEmail}
                      </span>
                      {status?.siteUrl ? ` · ${status.siteUrl}` : ""}
                    </span>
                  </div>
                ) : isValidating ? (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Validating your Jira token...
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-destructive">
                    <AlertCircle className="h-4 w-4" />
                    <span>
                      {status?.lastError || "Jira token is not valid."}
                    </span>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="jira-site-url">Jira Site URL</Label>
                <Input
                  id="jira-site-url"
                  type="url"
                  placeholder="https://your-domain.atlassian.net"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="jira-email">Jira Email</Label>
                <Input
                  id="jira-email"
                  type="email"
                  placeholder="you@company.com"
                  value={jiraEmail}
                  onChange={(e) => setJiraEmail(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="jira-token">API Token</Label>
                <Input
                  id="jira-token"
                  type="password"
                  placeholder="Paste your Jira API token"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Create one at id.atlassian.com → Security → API tokens.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <Button
                  type="submit"
                  disabled={
                    saveMutation.isPending ||
                    !siteUrl ||
                    !jiraEmail ||
                    !apiToken
                  }
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : connected ? (
                    "Update token"
                  ) : (
                    "Connect Jira"
                  )}
                </Button>

                {connected && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                  >
                    {deleteMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Disconnect"
                    )}
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
      </CardPanel>
    </Card>
  );
}
