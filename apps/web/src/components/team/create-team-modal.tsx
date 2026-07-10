import { X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import useCreateTeam from "@/hooks/mutations/team/use-create-team";
import { toast } from "@/lib/toast";

type CreateTeamModalProps = {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
};

export default function CreateTeamModal({
  open,
  onClose,
  workspaceId,
}: CreateTeamModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const { mutateAsync: createTeam, isPending } = useCreateTeam();

  const handleClose = () => {
    setName("");
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    try {
      await createTeam({ workspaceId, name: trimmedName });
      toast.success(t("team:teams.createSuccess"));
      handleClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("team:teams.createError"),
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose();
      }}
    >
      <DialogPopup className="w-full max-w-md" showCloseButton={false}>
        <div className="bg-card rounded-lg shadow-xl">
          <div className="flex items-start justify-between gap-4 border-b border-border p-4">
            <div className="space-y-1">
              <DialogTitle className="text-lg font-semibold text-foreground">
                {t("team:teams.createDialogTitle")}
              </DialogTitle>
              <p className="text-sm text-muted-foreground">
                {t("team:teams.createDialogDescription")}
              </p>
            </div>
            <DialogClose
              className="shrink-0 text-muted-foreground hover:text-foreground"
              render={<button type="button" />}
            >
              <X size={20} />
            </DialogClose>
          </div>

          <form onSubmit={handleSubmit} className="p-4">
            <div className="space-y-4">
              <div>
                <Label
                  htmlFor="team-name"
                  className="mb-1 block text-sm font-medium text-foreground"
                >
                  {t("team:teams.nameLabel")}
                </Label>
                <Input
                  id="team-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("team:teams.namePlaceholder")}
                  className="bg-card/50"
                  maxLength={100}
                  autoFocus
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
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
              <Button type="submit" disabled={isPending || !name.trim()}>
                {t("team:teams.createTeam")}
              </Button>
            </div>
          </form>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
