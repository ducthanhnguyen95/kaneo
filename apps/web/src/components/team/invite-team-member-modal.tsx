import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod/v4";
import useInviteWorkspaceUser from "@/hooks/mutations/workspace-user/use-invite-workspace-user";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";
import { toast } from "@/lib/toast";
import { Route } from "@/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/members";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "../ui/form";
import { Input } from "../ui/input";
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
};

type InvitableRole = "owner" | "admin" | "member";

const teamMemberSchema = z.object({
  email: z.string(),
  role: z.enum(["owner", "admin", "member"]),
});

type TeamMemberFormValues = z.infer<typeof teamMemberSchema>;

function InviteTeamMemberModal({ open, onClose }: Props) {
  const { t } = useTranslation();
  const { mutateAsync } = useInviteWorkspaceUser();
  const queryClient = useQueryClient();
  const { workspaceId } = Route.useParams();
  const { isOwner } = useWorkspacePermission();

  // Owners may grant any role; admins can only invite admins or members.
  const availableRoles: InvitableRole[] = useMemo(
    () => (isOwner ? ["owner", "admin", "member"] : ["admin", "member"]),
    [isOwner],
  );

  const form = useForm<TeamMemberFormValues>({
    resolver: standardSchemaResolver(teamMemberSchema),
    defaultValues: {
      email: "",
      role: "member",
    },
  });

  const onSubmit = async ({ email, role }: TeamMemberFormValues) => {
    try {
      await mutateAsync({ email, workspaceId, role });
      await queryClient.refetchQueries({
        queryKey: ["workspace-users", workspaceId],
      });

      toast.success(t("team:inviteModal.success"));

      resetInviteTeamMember();
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("team:inviteModal.error"),
      );
    }
  };

  const resetInviteTeamMember = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["workspace-users", workspaceId],
    });
    form.reset();
  };

  const resetAndCloseModal = () => {
    resetInviteTeamMember();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={resetAndCloseModal}>
      <DialogPopup className="w-full max-w-md" showCloseButton={false}>
        <div className="bg-card rounded-lg shadow-xl">
          <div className="flex items-center justify-between p-4 border-b border-border">
            <DialogTitle className="text-lg font-semibold text-foreground">
              {t("team:inviteModal.title")}
            </DialogTitle>
            <DialogClose
              className="text-muted-foreground hover:text-foreground"
              render={<button type="button" />}
            >
              <X size={20} />
            </DialogClose>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="p-4">
              <div className="space-y-4">
                <div>
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="block text-sm font-medium text-foreground mb-1">
                          {t("team:inviteModal.emailLabel")}
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            placeholder={t("team:inviteModal.emailPlaceholder")}
                            className="bg-card/50"
                            autoFocus
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div>
                  <FormField
                    control={form.control}
                    name="role"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="block text-sm font-medium text-foreground mb-1">
                          {t("team:membersTable.columns.role")}
                        </FormLabel>
                        <FormControl>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger className="bg-card/50">
                              <SelectValue>
                                {t(`team:roles.${field.value}`)}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {availableRoles.map((role) => (
                                <SelectItem key={role} value={role}>
                                  {t(`team:roles.${role}`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 mt-6">
                <DialogClose
                  render={
                    <Button
                      className="bg-muted text-foreground hover:bg-accent"
                      type="button"
                    />
                  }
                >
                  {t("common:actions.cancel")}
                </DialogClose>
                <Button type="submit">
                  {t("team:inviteModal.sendInvitation")}
                </Button>
              </div>
            </form>
          </Form>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

export default InviteTeamMemberModal;
