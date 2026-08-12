import { useNavigate } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import useGetConfig from "@/hooks/queries/config/use-get-config";
import { usePendingInvitations } from "@/hooks/queries/invitation/use-pending-invitations";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";

type NavItem = {
  title: string;
  url: string;
  isActive: boolean;
  badge: number | null;
};

function NavSection({ label, items }: { label: string; items: NavItem[] }) {
  const navigate = useNavigate();
  return (
    <Collapsible defaultOpen className="group/collapsible">
      <SidebarGroup className="gap-1 p-2">
        <CollapsibleTrigger
          className="data-panel-open:[&_svg]:rotate-90"
          render={
            <SidebarGroupLabel className="h-7 cursor-pointer justify-between px-0 text-sidebar-accent-foreground" />
          }
        >
          <span>{label}</span>
          <ChevronRight className="h-3.5 w-3.5 text-sidebar-foreground/60 transition-transform duration-200" />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {items.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    tooltip={item.title}
                    isActive={item.isActive}
                    size="default"
                    className="h-8 ps-3.5 text-sm hover:bg-transparent hover:text-sidebar-accent-foreground active:bg-transparent"
                    onClick={() => navigate({ to: item.url })}
                  >
                    <span>{item.title}</span>
                    {item.badge !== null && (
                      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-sm border border-sidebar-border/60 px-1 text-[11px] font-medium text-sidebar-foreground/80">
                        {item.badge}
                      </span>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsiblePanel>
      </SidebarGroup>
    </Collapsible>
  );
}

export function NavMain() {
  const { t } = useTranslation();
  const { data: workspace } = useActiveWorkspace();
  const { data: invitations = [] } = usePendingInvitations();
  const { data: config } = useGetConfig();
  const { role } = useWorkspacePermission();

  if (!workspace) return null;

  const pendingCount = invitations.length;
  const path = window.location.pathname;

  const overviewItems: NavItem[] = [
    {
      title: t("navigation:sidebar.projects"),
      url: `/dashboard/workspace/${workspace.id}`,
      isActive: path === `/dashboard/workspace/${workspace.id}`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.timesheet"),
      url: `/dashboard/workspace/${workspace.id}/timesheet`,
      isActive: path === `/dashboard/workspace/${workspace.id}/timesheet`,
      badge: null,
    },
    ...(config?.enableTimeLogMonitoring &&
    (role === "owner" || role === "admin")
      ? [
          {
            title: "Monitoring",
            url: `/dashboard/workspace/${workspace.id}/monitoring`,
            isActive:
              path === `/dashboard/workspace/${workspace.id}/monitoring`,
            badge: null,
          },
        ]
      : []),
    {
      title: t("navigation:sidebar.teams"),
      url: `/dashboard/workspace/${workspace.id}/teams`,
      isActive: path === `/dashboard/workspace/${workspace.id}/teams`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.members"),
      url: `/dashboard/workspace/${workspace.id}/members`,
      isActive: path === `/dashboard/workspace/${workspace.id}/members`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.invitations"),
      url: "/dashboard/invitations",
      isActive: path === "/dashboard/invitations",
      badge: pendingCount > 0 ? pendingCount : null,
    },
  ];

  const personalItems: NavItem[] = [
    {
      title: t("navigation:sidebar.myTasks"),
      url: `/dashboard/workspace/${workspace.id}/my-tasks`,
      isActive: path === `/dashboard/workspace/${workspace.id}/my-tasks`,
      badge: null,
    },
    {
      title: t("navigation:sidebar.myTimeLogs"),
      url: `/dashboard/workspace/${workspace.id}/my-time-logs`,
      isActive: path === `/dashboard/workspace/${workspace.id}/my-time-logs`,
      badge: null,
    },
  ];

  return (
    <>
      <NavSection
        label={t("navigation:sidebar.overview")}
        items={overviewItems}
      />
      <NavSection
        label={t("navigation:sidebar.personal")}
        items={personalItems}
      />
    </>
  );
}
