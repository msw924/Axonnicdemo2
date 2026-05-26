import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Activity, Database, Brain, Settings, ChevronLeft, ChevronRight, Tags, Gamepad2, CircleDot } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConnectionIndicator } from "./ConnectionIndicator";
import { useStatusPolling } from "@/hooks/useStatusPolling";
import type { LucideIcon } from "lucide-react";

type NavItemProps = {
  icon: LucideIcon;
  label: string;
  to: string;
  active: boolean;
  collapsed: boolean;
  badge?: string;
};

function NavItem({ icon: Icon, label, to, active, collapsed, badge }: NavItemProps) {
  return (
    <Link
      to={to}
      className={cn(
        "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
        active
          ? "bg-sidebar-muted text-sidebar-foreground"
          : "text-sidebar-foreground/70 hover:bg-sidebar-muted hover:text-sidebar-foreground",
        collapsed && "justify-center px-2"
      )}
      title={collapsed ? label : undefined}
    >
      <Icon className="h-5 w-5 shrink-0" />
      {!collapsed && (
        <>
          <span className="truncate">{label}</span>
          {badge && (
            <span className="ml-auto text-xs text-sidebar-foreground/50">{badge}</span>
          )}
        </>
      )}
    </Link>
  );
}

export function AppSidebar() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const { status } = useStatusPolling(2000);

  const isActive = (path: string) => {
    if (path === "/app/monitor") return location.pathname === "/app/monitor" || location.pathname === "/app";
    return location.pathname.startsWith(path);
  };

  return (
    <aside
      className={cn(
        "flex flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200",
        collapsed ? "w-16" : "w-60"
      )}
    >
      {/* Logo — links back to landing page */}
      <Link to="/" className="flex h-14 items-center border-b border-sidebar-border px-4 hover:bg-sidebar-muted transition-colors">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent">
            <Activity className="h-4 w-4 text-white" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <span className="text-sm font-bold text-sidebar-foreground">Axonnic</span>
              <span className="ml-1.5 text-[10px] text-sidebar-foreground/40">HD-sEMG</span>
            </div>
          )}
        </div>
      </Link>

      {/* Nav */}
      <nav className="flex-1 space-y-1 p-2">
        <NavItem icon={Activity} label="Monitor" to="/app/monitor" active={isActive("/app/monitor")} collapsed={collapsed} />
        <NavItem icon={Tags} label="Labelling" to="/app/labelling" active={isActive("/app/labelling")} collapsed={collapsed} />
        <NavItem icon={CircleDot} label="Collect" to="/app/collect" active={isActive("/app/collect")} collapsed={collapsed} />
        <NavItem icon={Database} label="Recordings" to="/app/recordings" active={isActive("/app/recordings")} collapsed={collapsed} />
        <NavItem icon={Brain} label="Models" to="/app/models" active={isActive("/app/models")} collapsed={collapsed} />
        <NavItem icon={Gamepad2} label="Mapping" to="/app/mapping" active={isActive("/app/mapping")} collapsed={collapsed} />
        <NavItem icon={Settings} label="Settings" to="/app/settings" active={isActive("/app/settings")} collapsed={collapsed} />
      </nav>

      {/* Connection status */}
      <div className="border-t border-sidebar-border p-3">
        <ConnectionIndicator status={status} collapsed={collapsed} />
      </div>

      {/* Collapse toggle */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center justify-center border-t border-sidebar-border py-2 text-sidebar-foreground/40 hover:text-sidebar-foreground/70 transition-colors"
      >
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
    </aside>
  );
}
