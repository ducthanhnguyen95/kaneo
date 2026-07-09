import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && handleClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{t("team:teams.createDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("team:teams.createDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("team:teams.namePlaceholder")}
              maxLength={100}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              {t("common:actions.cancel")}
            </Button>
            <Button type="submit" disabled={isPending || !name.trim()}>
              <Plus className="h-3.5 w-3.5" />
              {t("team:teams.createTeam")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
