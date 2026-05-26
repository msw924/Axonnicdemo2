import { Outlet } from "react-router-dom";
import { AppSidebar } from "./AppSidebar";
import { StatusBar } from "./StatusBar";

export function AppShell() {
  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <div className="flex flex-1 flex-col min-w-0">
        <StatusBar />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
