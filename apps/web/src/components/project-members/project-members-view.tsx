import { useNavigate } from "@tanstack/react-router";
import { AlertCircle, Trash2, UsersRound } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/components/providers/auth-provider/hooks/use-auth";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Frame,
  FrameDescription,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/ui/frame";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ProjectMemberRequestError } from "@/fetchers/project-member/project-member-request-error";
import useRemoveProjectMember from "@/hooks/mutations/project-member/use-remove-project-member";
import useUpdateProjectMemberRole from "@/hooks/mutations/project-member/use-update-project-member-role";
import { getApiErrorTranslationKey } from "@/lib/api-request-error";
import { getAvatarFallback } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import type {
  ProjectMember,
  ProjectMembersResponse,
  ProjectRole,
} from "@/types/project-member";

type ProjectMembersViewProps = {
  data?: ProjectMembersResponse;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  projectId: string;
  projectName?: string;
  workspaceId: string;
};

const memberSkeletonColumnKeys = ["member", "team", "role", "actions"];
const memberSkeletonRowKeys = [
  "member-row-one",
  "member-row-two",
  "member-row-three",
  "member-row-four",
];

function isLastPmError(error: unknown) {
  return (
    error instanceof ProjectMemberRequestError &&
    (error.code === "PROJECT_LAST_PM" || (!error.code && error.status === 409))
  );
}

function MemberTeams({ member }: { member: ProjectMember }) {
  const { t } = useTranslation();
  const [firstTeam, ...remainingTeams] = member.teams;

  if (!firstTeam) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <div className="flex items-center gap-1.5">
      <Badge variant="outline" className="max-w-40 truncate">
        {firstTeam.name}
      </Badge>
      {remainingTeams.length > 0 ? (
        <Badge
          variant="secondary"
          aria-label={t("projectMembers:member.moreTeams", {
            count: remainingTeams.length,
          })}
        >
          +{remainingTeams.length}
        </Badge>
      ) : null}
    </div>
  );
}

function LoadingMembersTable({ canManage = true }: { canManage?: boolean }) {
  const { t } = useTranslation();
  const columnCount = canManage ? 4 : 3;

  return (
    <Table
      aria-label={t("projectMembers:loading")}
      className="min-w-[45rem] table-fixed"
    >
      <TableHeader>
        <TableRow>
          {memberSkeletonColumnKeys.slice(0, columnCount).map((key) => (
            <TableHead key={key}>
              <Skeleton className="h-3.5 w-20" />
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {memberSkeletonRowKeys.map((rowKey) => (
          <TableRow key={rowKey}>
            <TableCell>
              <div className="flex items-center gap-3">
                <Skeleton className="size-8 rounded-full" />
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-44" />
                </div>
              </div>
            </TableCell>
            {memberSkeletonColumnKeys.slice(1, columnCount).map((key) => (
              <TableCell key={`${rowKey}-${key}`}>
                <Skeleton className="h-5 w-20" />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function ProjectMembersView({
  data,
  isLoading,
  isError,
  onRetry,
  projectId,
  projectName,
  workspaceId,
}: ProjectMembersViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();
  const roleItems = useMemo<Array<{ label: string; value: ProjectRole }>>(
    () => [
      { label: t("projectMembers:roles.pm"), value: "pm" },
      {
        label: t("projectMembers:roles.member"),
        value: "member",
      },
    ],
    [t],
  );
  const [memberToRemove, setMemberToRemove] = useState<ProjectMember | null>(
    null,
  );
  const updateRoleMutation = useUpdateProjectMemberRole();
  const removeMemberMutation = useRemoveProjectMember(workspaceId);

  const members = data?.members ?? [];
  const canManage = data?.canManage ?? false;
  const pmCount = data?.pmCount ?? 0;
  const onlyPmRemains =
    members.length === 1 && members[0]?.role === "pm" && pmCount === 1;

  const handleRoleChange = async (
    member: ProjectMember,
    role: ProjectRole | null,
  ) => {
    if (!role || role === member.role) return;

    try {
      await updateRoleMutation.mutateAsync({
        projectId,
        userId: member.userId,
        role,
      });
      toast.success(
        t("projectMembers:toast.roleSuccess", {
          name: member.name,
          role: t(`projectMembers:roles.${role}`),
        }),
      );
    } catch (error) {
      const errorKey = getApiErrorTranslationKey(error);
      toast.error(
        isLastPmError(error)
          ? t("projectMembers:toast.lastPmError")
          : t(errorKey ?? "projectMembers:toast.roleError"),
      );
    }
  };

  const handleRemoveMember = async () => {
    if (!memberToRemove) return;

    try {
      const result = await removeMemberMutation.mutateAsync({
        projectId,
        userId: memberToRemove.userId,
      });
      toast.success(
        t("projectMembers:toast.removeSuccess", {
          name: memberToRemove.name,
        }),
      );
      const removedCurrentUser = memberToRemove.userId === currentUser?.id;
      setMemberToRemove(null);

      if (removedCurrentUser && result.accessRevoked) {
        await navigate({
          to: "/dashboard/workspace/$workspaceId",
          params: { workspaceId },
        });
      }
    } catch (error) {
      const errorKey = getApiErrorTranslationKey(error);
      toast.error(
        isLastPmError(error)
          ? t("projectMembers:toast.lastPmError")
          : t(errorKey ?? "projectMembers:toast.removeError"),
      );
    }
  };

  return (
    <>
      <div className="h-full overflow-y-auto p-4 sm:p-6">
        <Frame className="mx-auto w-full max-w-6xl">
          <FrameHeader>
            <FrameTitle>{t("projectMembers:title")}</FrameTitle>
            <FrameDescription>
              {t("projectMembers:description", {
                count: data ? members.length : "…",
              })}
            </FrameDescription>
          </FrameHeader>

          <FramePanel className="overflow-x-auto p-0">
            {isLoading ? (
              <LoadingMembersTable />
            ) : isError ? (
              <div className="p-4">
                <Alert variant="error">
                  <AlertCircle />
                  <AlertTitle>{t("projectMembers:error.title")}</AlertTitle>
                  <AlertDescription>
                    {t("projectMembers:error.description")}
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={onRetry}
                    >
                      {t("projectMembers:actions.retry")}
                    </Button>
                  </AlertAction>
                </Alert>
              </div>
            ) : members.length === 0 ? (
              <Empty className="min-h-80">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <UsersRound aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>{t("projectMembers:empty.title")}</EmptyTitle>
                  <EmptyDescription>
                    {t("projectMembers:empty.description")}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onRetry}
                  >
                    {t("projectMembers:actions.retry")}
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <Table
                className="min-w-[45rem] table-fixed"
                aria-label={t("projectMembers:table.label")}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[42%] ps-5">
                      {t("projectMembers:table.member")}
                    </TableHead>
                    <TableHead className="w-[23%]">
                      {t("projectMembers:table.team")}
                    </TableHead>
                    <TableHead className={canManage ? "w-[25%]" : "w-[35%]"}>
                      {t("projectMembers:table.projectRole")}
                    </TableHead>
                    {canManage ? (
                      <TableHead className="w-[10%] pe-5 text-right">
                        {t("projectMembers:table.actions")}
                      </TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => {
                    const isLastPm = member.role === "pm" && pmCount === 1;
                    const isUpdatingRole =
                      updateRoleMutation.isPending &&
                      updateRoleMutation.variables?.userId === member.userId;

                    return (
                      <TableRow key={member.id}>
                        <TableCell className="ps-5">
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar className="size-8">
                              <AvatarImage
                                src={member.image ?? ""}
                                alt={t("projectMembers:member.avatarAlt", {
                                  name: member.name,
                                })}
                              />
                              <AvatarFallback className="text-xs">
                                {getAvatarFallback(member.name, member.email)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex min-w-0 flex-col gap-1">
                              <span className="truncate font-medium">
                                {member.name}
                              </span>
                              <span className="truncate text-xs text-muted-foreground">
                                {member.email}
                              </span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <MemberTeams member={member} />
                        </TableCell>
                        <TableCell>
                          {canManage ? (
                            <div className="flex flex-col items-start gap-1.5">
                              <Select
                                items={roleItems}
                                value={roleItems.find(
                                  (item) => item.value === member.role,
                                )}
                                itemToStringValue={(item) => item.value}
                                disabled={updateRoleMutation.isPending}
                                onValueChange={(item) =>
                                  void handleRoleChange(
                                    member,
                                    item?.value ?? null,
                                  )
                                }
                              >
                                <SelectTrigger
                                  size="sm"
                                  className="w-28"
                                  aria-describedby={
                                    isLastPm
                                      ? `last-pm-description-${member.userId}`
                                      : undefined
                                  }
                                >
                                  <SelectValue>
                                    {t(`projectMembers:roles.${member.role}`)}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                  {roleItems.map((item) => (
                                    <SelectItem
                                      key={item.value}
                                      value={item}
                                      disabled={
                                        item.value === "member" && isLastPm
                                      }
                                    >
                                      {item.label}
                                    </SelectItem>
                                  ))}
                                </SelectPopup>
                              </Select>
                              {isUpdatingRole ? (
                                <span className="text-xs text-muted-foreground">
                                  {t("projectMembers:roleUpdating")}
                                </span>
                              ) : isLastPm ? (
                                <span
                                  id={`last-pm-description-${member.userId}`}
                                  className="max-w-52 whitespace-normal text-xs text-muted-foreground"
                                >
                                  {t("projectMembers:lastPmDescription")}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <Badge
                              variant={
                                member.role === "pm" ? "default" : "secondary"
                              }
                            >
                              {t(`projectMembers:roles.${member.role}`)}
                            </Badge>
                          )}
                        </TableCell>
                        {canManage ? (
                          <TableCell className="pe-5 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={isLastPm}
                              title={
                                isLastPm
                                  ? t("projectMembers:lastPmDescription")
                                  : t("projectMembers:actions.removeMember", {
                                      name: member.name,
                                    })
                              }
                              aria-label={
                                isLastPm
                                  ? t("projectMembers:lastPmDescription")
                                  : t("projectMembers:actions.removeMember", {
                                      name: member.name,
                                    })
                              }
                              onClick={() => setMemberToRemove(member)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </FramePanel>

          {onlyPmRemains ? (
            <FrameFooter className="flex flex-col gap-1">
              <p className="text-sm font-medium">
                {t("projectMembers:onlyPm.title")}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("projectMembers:onlyPm.description")}
              </p>
            </FrameFooter>
          ) : null}
        </Frame>
      </div>

      <AlertDialog
        open={!!memberToRemove}
        onOpenChange={(open) => {
          if (!open && !removeMemberMutation.isPending) {
            setMemberToRemove(null);
          }
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("projectMembers:removeDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("projectMembers:removeDialog.description", {
                name: memberToRemove?.name ?? "",
                project: projectName ?? t("projectMembers:projectFallback"),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              render={
                <Button
                  type="button"
                  variant="ghost"
                  disabled={removeMemberMutation.isPending}
                />
              }
            >
              {t("common:actions.cancel")}
            </AlertDialogClose>
            <Button
              type="button"
              variant="destructive"
              loading={removeMemberMutation.isPending}
              onClick={() => void handleRemoveMember()}
            >
              {t("projectMembers:removeDialog.confirm")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
