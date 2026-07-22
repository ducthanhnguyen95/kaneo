import { AlertCircle, Search, UsersRound } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import useAddProjectMembers from "@/hooks/mutations/project-member/use-add-project-members";
import useGetAvailableProjectMembers from "@/hooks/queries/project-member/use-get-available-project-members";
import { getApiErrorTranslationKey } from "@/lib/api-request-error";
import { getAvatarFallback } from "@/lib/avatar";
import { filterAvailableProjectMembers } from "@/lib/project-members";
import { toast } from "@/lib/toast";
import type { AvailableProjectMember } from "@/types/project-member";

type AddProjectMembersDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
};

const availableMemberSkeletonKeys = [
  "available-member-one",
  "available-member-two",
  "available-member-three",
  "available-member-four",
];

export default function AddProjectMembersDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
}: AddProjectMembersDialogProps) {
  const { t } = useTranslation();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const availableMembersQuery = useGetAvailableProjectMembers({
    projectId,
    enabled: open,
  });
  const { mutateAsync: addProjectMembers, isPending } =
    useAddProjectMembers(workspaceId);

  const availableMembers = (availableMembersQuery.data ??
    []) as AvailableProjectMember[];
  const filteredMembers = useMemo(
    () => filterAvailableProjectMembers(availableMembers, query),
    [availableMembers, query],
  );

  const resetDialog = () => {
    setQuery("");
    setSelectedUserIds(new Set());
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !isPending) {
      resetDialog();
    }
    onOpenChange(nextOpen || isPending);
  };

  const toggleMember = (userId: string, checked: boolean) => {
    setSelectedUserIds((current) => {
      const next = new Set(current);
      if (checked) next.add(userId);
      else next.delete(userId);
      return next;
    });
  };

  const handleAddMembers = async () => {
    if (selectedUserIds.size === 0) return;

    try {
      await addProjectMembers({
        projectId,
        userIds: [...selectedUserIds],
      });
      toast.success(
        t("projectMembers:toast.addSuccess", {
          count: selectedUserIds.size,
        }),
      );
      resetDialog();
      onOpenChange(false);
    } catch (error) {
      toast.error(
        t(getApiErrorTranslationKey(error) ?? "projectMembers:toast.addError"),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-xl" showCloseButton={!isPending}>
        <DialogHeader>
          <DialogTitle>{t("projectMembers:addDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("projectMembers:addDialog.description")}
          </DialogDescription>
        </DialogHeader>

        <DialogPanel className="flex min-h-80 flex-col gap-4">
          <Field>
            <FieldLabel className="sr-only" htmlFor={searchId}>
              {t("projectMembers:addDialog.searchLabel")}
            </FieldLabel>
            <div className="relative w-full">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-2.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={searchId}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("projectMembers:addDialog.searchPlaceholder")}
                className="ps-8"
                autoFocus
              />
            </div>
          </Field>

          {availableMembersQuery.isLoading ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              <span className="sr-only">{t("projectMembers:loading")}</span>
              {availableMemberSkeletonKeys.map((key) => (
                <div
                  key={key}
                  className="flex items-center gap-3 rounded-lg border p-3"
                >
                  <Skeleton className="size-4" />
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-36" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                </div>
              ))}
            </div>
          ) : availableMembersQuery.isError ? (
            <Alert variant="error">
              <AlertCircle />
              <AlertTitle>
                {t("projectMembers:addDialog.loadErrorTitle")}
              </AlertTitle>
              <AlertDescription>
                <span>
                  {t("projectMembers:addDialog.loadErrorDescription")}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void availableMembersQuery.refetch()}
                >
                  {t("projectMembers:actions.retry")}
                </Button>
              </AlertDescription>
            </Alert>
          ) : filteredMembers.length === 0 ? (
            <Empty className="min-h-52 py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UsersRound aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {query
                    ? t("projectMembers:addDialog.noResultsTitle")
                    : t("projectMembers:addDialog.noAvailableTitle")}
                </EmptyTitle>
                <EmptyDescription>
                  {query
                    ? t("projectMembers:addDialog.noResultsDescription", {
                        query,
                      })
                    : t("projectMembers:addDialog.noAvailableDescription")}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {query ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setQuery("")}
                  >
                    {t("projectMembers:actions.clearSearch")}
                  </Button>
                ) : (
                  <DialogClose
                    render={
                      <Button type="button" variant="outline" size="sm" />
                    }
                  >
                    {t("common:actions.close")}
                  </DialogClose>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            <ul
              className="flex flex-col gap-1"
              aria-label={t("projectMembers:addDialog.availableMembersLabel")}
            >
              {filteredMembers.map((member) => {
                const checkboxId = `project-member-${member.userId}`;
                const selected = selectedUserIds.has(member.userId);

                return (
                  <li key={member.userId}>
                    <Label
                      htmlFor={checkboxId}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 hover:bg-muted/72 has-data-checked:border-border has-data-checked:bg-muted/72"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={selected}
                        onCheckedChange={(checked) =>
                          toggleMember(member.userId, checked)
                        }
                      />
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
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">
                          {member.name}
                        </span>
                        <span className="truncate text-xs font-normal text-muted-foreground">
                          {member.email}
                        </span>
                      </span>
                      {member.teams[0] ? (
                        <Badge variant="outline" className="max-w-32 truncate">
                          {member.teams[0].name}
                        </Badge>
                      ) : null}
                    </Label>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogPanel>

        <DialogFooter>
          <DialogClose
            render={
              <Button type="button" variant="ghost" disabled={isPending} />
            }
          >
            {t("common:actions.cancel")}
          </DialogClose>
          <Button
            type="button"
            loading={isPending}
            disabled={selectedUserIds.size === 0}
            onClick={() => void handleAddMembers()}
          >
            {t("projectMembers:addDialog.addSelected", {
              count: selectedUserIds.size,
            })}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
