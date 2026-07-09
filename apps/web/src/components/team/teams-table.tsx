import { Crown, Plus, Settings, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import useDeleteTeam from "@/hooks/mutations/team/use-delete-team";
import useGetTeams from "@/hooks/queries/team/use-get-teams";
import { toast } from "@/lib/toast";
import { Route } from "@/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/teams";
import type { Team } from "@/types/team";
import type { WorkspaceUser } from "@/types/workspace-user";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Avatar, AvatarFallback } from "../ui/avatar";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import TeamMembersModal from "./team-members-modal";

function TeamsTable({
  workspaceUsers,
  canCreateTeam = false,
  onCreateTeam,
}: {
  workspaceUsers: WorkspaceUser[];
  canCreateTeam?: boolean;
  onCreateTeam?: () => void;
}) {
  const { t } = useTranslation();
  const { workspaceId } = Route.useParams();
  const { data: teams = [], isLoading } = useGetTeams({ workspaceId });
  const [managingTeam, setManagingTeam] = useState<Team | null>(null);
  const [teamToDelete, setTeamToDelete] = useState<Team | null>(null);

  const { mutateAsync: deleteTeam, isPending: isDeleting } = useDeleteTeam();

  const handleDeleteTeam = async () => {
    if (!teamToDelete) return;
    try {
      await deleteTeam({ teamId: teamToDelete.id, workspaceId });
      toast.success(t("team:teams.deleteSuccess"));
    } catch {
      toast.error(t("team:teams.deleteError"));
    } finally {
      setTeamToDelete(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <p className="text-muted-foreground text-sm">
          {t("common:empty.loading")}
        </p>
      </div>
    );
  }

  if (teams.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-6">
          <div className="w-16 h-16 mx-auto rounded-xl bg-muted flex items-center justify-center">
            <span className="text-2xl">🏆</span>
          </div>
          <div className="space-y-2">
            <h3 className="text-xl font-semibold">
              {t("team:teams.emptyTitle")}
            </h3>
            <p className="text-muted-foreground">
              {t("team:teams.emptyDescription")}
            </p>
          </div>
          {canCreateTeam && onCreateTeam ? (
            <Button
              onClick={onCreateTeam}
              variant="outline"
              size="sm"
              className="gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              {t("team:teams.createTeam")}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-muted-foreground text-xs w-1/3 pl-6">
              {t("team:teams.columns.name")}
            </TableHead>
            <TableHead className="text-muted-foreground text-xs">
              {t("team:teams.columns.members")}
            </TableHead>
            <TableHead className="text-muted-foreground text-xs">
              {t("team:teams.columns.leader")}
            </TableHead>
            <TableHead className="text-muted-foreground text-xs pr-6 text-right">
              {t("team:teams.columns.actions")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {teams.map((team) => (
            <TableRow key={team.id}>
              <TableCell className="pl-6">
                <div className="flex items-center gap-2">
                  <Avatar className="h-7 w-7">
                    <AvatarFallback className="text-xs bg-primary/10 text-primary">
                      {team.name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-medium">{team.name}</span>
                </div>
              </TableCell>
              <TableCell>
                <span className="text-sm text-muted-foreground">
                  {team.memberCount}
                </span>
              </TableCell>
              <TableCell>
                {team.leader ? (
                  <div className="flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-sm">{team.leader.name}</span>
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {t("team:teams.noLeader")}
                  </span>
                )}
              </TableCell>
              <TableCell className="pr-6 text-right">
                <div className="flex items-center justify-end gap-1">
                  <Button
                    variant="outline"
                    size="xs"
                    className="gap-1"
                    onClick={() => setManagingTeam(team)}
                  >
                    <Settings className="w-3 h-3" />
                    {t("team:teams.manage")}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    className="gap-1 text-destructive hover:text-destructive border-destructive/30 hover:border-destructive/60"
                    onClick={() => setTeamToDelete(team)}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {managingTeam && (
        <TeamMembersModal
          open={!!managingTeam}
          onClose={() => setManagingTeam(null)}
          team={managingTeam}
          workspaceId={workspaceId}
          workspaceUsers={workspaceUsers}
        />
      )}

      <AlertDialog
        open={!!teamToDelete}
        onOpenChange={(open) => !open && setTeamToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("team:teams.deleteDialogTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("team:teams.deleteDialogDescription", {
                name: teamToDelete?.name,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              render={<Button variant="outline" type="button" />}
            >
              {t("common:actions.cancel")}
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={handleDeleteTeam}
              disabled={isDeleting}
            >
              {t("common:actions.delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default TeamsTable;
