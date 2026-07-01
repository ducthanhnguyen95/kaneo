import { Crown, UserMinus, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import useAddTeamMember from "@/hooks/mutations/team/use-add-team-member";
import useRemoveTeamMember from "@/hooks/mutations/team/use-remove-team-member";
import useSetTeamMemberRole from "@/hooks/mutations/team/use-set-team-member-role";
import useGetTeamMembers from "@/hooks/queries/team/use-get-team-members";
import { toast } from "@/lib/toast";
import type { Team, TeamMember } from "@/types/team";
import type { WorkspaceUser } from "@/types/workspace-user";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

type Props = {
  open: boolean;
  onClose: () => void;
  team: Team;
  workspaceId: string;
  workspaceUsers: WorkspaceUser[];
};

function TeamMembersModal({
  open,
  onClose,
  team,
  workspaceId,
  workspaceUsers,
}: Props) {
  const { t } = useTranslation();
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  const { data: members = [], isLoading } = useGetTeamMembers({
    teamId: team.id,
    workspaceId,
  });

  const { mutateAsync: addMember, isPending: isAdding } = useAddTeamMember();
  const { mutateAsync: removeMember, isPending: isRemoving } =
    useRemoveTeamMember();
  const { mutateAsync: setRole, isPending: isSettingRole } =
    useSetTeamMemberRole();

  const memberUserIds = new Set(members.map((m) => m.userId));
  const availableUsers = workspaceUsers.filter(
    (u) => !memberUserIds.has(u.user.id),
  );

  const handleAddMember = async () => {
    if (!selectedUserId) return;
    try {
      await addMember({ teamId: team.id, workspaceId, userId: selectedUserId });
      setSelectedUserId("");
      toast.success(t("team:teams.addMemberSuccess"));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("team:teams.addMemberError"),
      );
    }
  };

  const handleRemoveMember = async (member: TeamMember) => {
    try {
      await removeMember({
        teamId: team.id,
        workspaceId,
        userId: member.userId,
      });
      toast.success(t("team:teams.removeMemberSuccess"));
    } catch {
      toast.error(t("team:teams.removeMemberError"));
    }
  };

  const handleSetLeader = async (member: TeamMember) => {
    const isLeader = member.role === "teamleader";
    try {
      await setRole({
        teamId: team.id,
        workspaceId,
        userId: member.userId,
        role: isLeader ? null : "teamleader",
      });
      toast.success(
        isLeader
          ? t("team:teams.removeLeaderSuccess")
          : t("team:teams.setLeaderSuccess"),
      );
    } catch {
      toast.error(t("team:teams.setLeaderError"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogPopup className="w-full max-w-lg" showCloseButton={false}>
        <div className="bg-card rounded-lg shadow-xl">
          <div className="flex items-center justify-between p-4 border-b border-border">
            <DialogTitle className="text-lg font-semibold text-foreground">
              {team.name}
            </DialogTitle>
            <DialogClose
              className="text-muted-foreground hover:text-foreground"
              render={<button type="button" />}
            >
              <X size={20} />
            </DialogClose>
          </div>

          <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
            {isLoading ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                {t("common:empty.loading")}
              </p>
            ) : members.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                {t("team:teams.noMembers")}
              </p>
            ) : (
              <ul className="space-y-2">
                {members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-3 p-2 rounded-md hover:bg-muted/50"
                  >
                    <Avatar className="h-8 w-8 shrink-0">
                      <AvatarImage src={member.user.image ?? undefined} />
                      <AvatarFallback className="text-xs">
                        {member.user.name.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {member.user.name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {member.user.email}
                      </p>
                    </div>
                    {member.role === "teamleader" && (
                      <Badge variant="outline" className="gap-1 shrink-0">
                        <Crown className="w-3 h-3" />
                        {t("team:teams.teamLeader")}
                      </Badge>
                    )}
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title={
                          member.role === "teamleader"
                            ? t("team:teams.removeLeader")
                            : t("team:teams.setLeader")
                        }
                        onClick={() => handleSetLeader(member)}
                        disabled={isSettingRole}
                      >
                        <Crown
                          className={`w-3.5 h-3.5 ${member.role === "teamleader" ? "text-amber-500" : "text-muted-foreground"}`}
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        title={t("team:teams.removeMember")}
                        onClick={() => handleRemoveMember(member)}
                        disabled={isRemoving}
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {availableUsers.length > 0 && (
            <div className="p-4 border-t border-border">
              <p className="text-sm font-medium mb-2">
                {t("team:teams.addMember")}
              </p>
              <div className="flex gap-2">
                <div className="flex-1">
                  <Select
                    value={selectedUserId}
                    onValueChange={(val) => setSelectedUserId(val ?? "")}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={t("team:teams.selectMemberPlaceholder")}
                      >
                        {availableUsers.find(
                          (u) => u.user.id === selectedUserId,
                        )?.user.name ?? t("team:teams.selectMemberPlaceholder")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {availableUsers.map((u) => (
                        <SelectItem key={u.user.id} value={u.user.id}>
                          {u.user.name} ({u.user.email})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  onClick={handleAddMember}
                  disabled={!selectedUserId || isAdding}
                  size="default"
                >
                  {t("team:teams.add")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogPopup>
    </Dialog>
  );
}

export default TeamMembersModal;
