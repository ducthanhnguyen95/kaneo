import { Check, Search, X } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ShortcutNumber } from "@/components/ui/shortcut-number";
import { useUpdateTaskAssignee } from "@/hooks/mutations/task/use-update-task-assignee";
import { useGetActiveWorkspaceUsers } from "@/hooks/queries/workspace-users/use-get-active-workspace-users";
import { useNumberedShortcuts } from "@/hooks/use-numbered-shortcuts";
import { toast } from "@/lib/toast";
import type Task from "@/types/task";

const INITIAL_VISIBLE_USERS = 40;
const VISIBLE_USERS_STEP = 40;

type TaskAssigneePopoverProps = {
  task: Task;
  workspaceId: string;
  children: React.ReactNode;
};

function matchesAssigneeSearch(
  query: string,
  name: string,
  email?: string | null,
): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;

  const normalizedName = name.toLowerCase();
  const normalizedEmail = email?.toLowerCase() ?? "";

  return (
    normalizedName.includes(normalizedQuery) ||
    normalizedEmail.includes(normalizedQuery)
  );
}

export default function TaskAssigneePopover({
  task,
  workspaceId,
  children,
}: TaskAssigneePopoverProps) {
  const { t } = useTranslation();
  const { user: currentUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleUsersCount, setVisibleUsersCount] = useState(
    INITIAL_VISIBLE_USERS,
  );
  const { mutateAsync: updateTaskAssignee } = useUpdateTaskAssignee();
  const { data: workspaceUsers } = useGetActiveWorkspaceUsers(workspaceId);

  const usersOptions = useMemo(() => {
    return (
      workspaceUsers?.members?.map((member) => ({
        label: member?.user?.name ?? member.userId,
        value: member.userId,
        image: member?.user?.image ?? "",
        name: member?.user?.name ?? "",
        email: member?.user?.email ?? "",
      })) ?? []
    );
  }, [workspaceUsers]);

  const filteredUsersOptions = useMemo(() => {
    return usersOptions.filter((user) =>
      matchesAssigneeSearch(searchQuery, user.name, user.email),
    );
  }, [searchQuery, usersOptions]);

  const handleAssigneeChange = useCallback(
    async (newUserId: string) => {
      try {
        await updateTaskAssignee({
          ...task,
          userId: newUserId,
        });
        setOpen(false);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("tasks:popover.assignee.updateError"),
        );
      }
    },
    [t, task, updateTaskAssignee],
  );

  const shortcutOptions = useMemo(() => {
    if (searchQuery.trim()) {
      return [];
    }

    const unassignedOption = { onSelect: () => handleAssigneeChange("") };
    const userOptions = filteredUsersOptions.slice(0, 8).map((user) => ({
      onSelect: () => handleAssigneeChange(user.value),
    }));
    return [unassignedOption, ...userOptions];
  }, [filteredUsersOptions, handleAssigneeChange, searchQuery]);

  const visibleUsersOptions = useMemo(() => {
    return filteredUsersOptions.slice(0, visibleUsersCount);
  }, [filteredUsersOptions, visibleUsersCount]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setSearchQuery("");
      setVisibleUsersCount(INITIAL_VISIBLE_USERS);
    }
  }, []);

  const handleListScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const target = event.currentTarget;
      const nearBottom =
        target.scrollHeight - target.scrollTop - target.clientHeight < 48;

      if (!nearBottom) return;

      setVisibleUsersCount((current) => {
        const totalUsers = filteredUsersOptions.length;
        return Math.min(current + VISIBLE_USERS_STEP, totalUsers);
      });
    },
    [filteredUsersOptions.length],
  );

  useNumberedShortcuts(open, shortcutOptions);

  const showAssignToMeInPopover =
    currentUser?.id && task.userId !== currentUser.id;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <div className="flex flex-col">
          <div className="relative flex items-center gap-2 border-b border-border p-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              // biome-ignore lint/a11y/noAutofocus: focus search input on popover open
              autoFocus
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setVisibleUsersCount(INITIAL_VISIBLE_USERS);
              }}
              onFocus={(event) => event.target.select()}
              placeholder={t("tasks:popover.assignee.searchPlaceholder")}
              className="w-full border-none bg-transparent pr-6 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                className="absolute right-2 text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setSearchQuery("");
                  setVisibleUsersCount(INITIAL_VISIBLE_USERS);
                }}
                aria-label={t("tasks:popover.assignee.clearSearch")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div
            className="max-h-80 space-y-1 overflow-y-auto p-1"
            onScroll={handleListScroll}
          >
            {showAssignToMeInPopover ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-full justify-start gap-2 px-2"
                onClick={() => handleAssigneeChange(currentUser.id)}
              >
                <Avatar className="h-6 w-6">
                  <AvatarImage
                    src={currentUser.image ?? ""}
                    alt={currentUser.name || ""}
                  />
                  <AvatarFallback className="border border-border/30 text-xs font-medium">
                    {currentUser.name?.charAt(0).toUpperCase() ?? "?"}
                  </AvatarFallback>
                </Avatar>
                <span className="truncate text-sm text-primary">
                  {t("tasks:popover.assignee.assignToMe")}
                </span>
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start gap-2 px-2"
              onClick={() => handleAssigneeChange("")}
            >
              <div
                className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-muted"
                title={t("tasks:popover.assignee.unassigned")}
              >
                <span className="text-[10px] font-medium text-muted-foreground">
                  ?
                </span>
              </div>
              <span className="text-sm">
                {t("tasks:popover.assignee.unassigned")}
              </span>
              {!task.userId ? (
                <Check className="ml-auto h-4 w-4" />
              ) : !searchQuery.trim() ? (
                <ShortcutNumber number={1} />
              ) : null}
            </Button>

            {visibleUsersOptions.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                {t("tasks:popover.assignee.noResults")}
              </p>
            ) : (
              visibleUsersOptions.map((user, index) => (
                <Button
                  key={user.value}
                  variant="ghost"
                  size="sm"
                  className="h-8 w-full justify-start gap-2 px-2"
                  onClick={() => handleAssigneeChange(user.value)}
                >
                  <Avatar className="h-6 w-6">
                    <AvatarImage src={user.image ?? ""} alt={user.name || ""} />
                    <AvatarFallback className="border border-border/30 text-xs font-medium">
                      {user.name?.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate text-sm">{user.label}</span>
                  {task.userId === user.value ? (
                    <Check className="ml-auto h-4 w-4 shrink-0" />
                  ) : !searchQuery.trim() && index < 8 ? (
                    <ShortcutNumber number={index + 2} />
                  ) : null}
                </Button>
              ))
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
