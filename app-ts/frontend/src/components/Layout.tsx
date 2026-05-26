import { Link, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function Layout() {
  const location = useLocation();
  const labelRoute = location.pathname.includes("/label");
  return (
    <div className="flex min-h-dvh flex-col">
      <div
        className={
          labelRoute
            ? "mx-auto flex w-full max-w-[min(100%,1920px)] flex-1 flex-col px-2 py-3 sm:px-3 md:py-4"
            : "mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-4 md:px-6 md:py-6"
        }
      >
        <header className="mb-4 flex shrink-0 flex-wrap items-center gap-4 md:mb-6">
          <h1 className="text-xl font-semibold tracking-tight">Axonnic</h1>
          <nav className="flex gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/">Live</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/label">Label data</Link>
            </Button>
          </nav>
        </header>
        <main className="flex min-h-0 flex-1 flex-col">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
