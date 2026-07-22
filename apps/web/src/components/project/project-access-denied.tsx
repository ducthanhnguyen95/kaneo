import { useNavigate } from "@tanstack/react-router";
import { LockKeyhole } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

type ProjectAccessDeniedProps = {
  workspaceId?: string;
};

export default function ProjectAccessDenied({
  workspaceId,
}: ProjectAccessDeniedProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const handleBack = () => {
    if (workspaceId) {
      void navigate({
        to: "/dashboard/workspace/$workspaceId",
        params: { workspaceId },
      });
      return;
    }
    void navigate({ to: "/dashboard" });
  };

  return (
    <Empty className="h-full min-h-80">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LockKeyhole aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{t("projectMembers:accessDenied.title")}</EmptyTitle>
        <EmptyDescription>
          {t("projectMembers:accessDenied.description")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" variant="outline" onClick={handleBack}>
          {t("projectMembers:accessDenied.backToProjects")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
