import { useNavigate } from "react-router-dom";
import { Activity, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LandingPage() {
  const navigate = useNavigate();

  const handleDemoLogin = () => {
    sessionStorage.setItem("axonnic-demo-auth", "true");
    navigate("/app/monitor");
  };

  return (
    <div className="min-h-dvh bg-background flex flex-col overflow-hidden relative">
      {/* Layer 1: 5 large circles */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
      </div>

      {/* SVG goo filter — makes lava circles merge and mold together */}
      <svg className="absolute" width="0" height="0" aria-hidden="true">
        <defs>
          <filter id="lava-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
              result="goo"
            />
          </filter>
        </defs>
      </svg>

      {/* Layer 2: 15 lava circles — goo filter makes them merge */}
      <div className="lava-layer pointer-events-none absolute inset-0 overflow-hidden">
        <div className="lava-circle" /><div className="lava-circle" /><div className="lava-circle" />
        <div className="lava-circle" /><div className="lava-circle" /><div className="lava-circle" />
        <div className="lava-circle" /><div className="lava-circle" /><div className="lava-circle" />
        <div className="lava-circle" /><div className="lava-circle" /><div className="lava-circle" />
        <div className="lava-circle" /><div className="lava-circle" /><div className="lava-circle" />
      </div>

      {/* Nav bar */}
      <header className="relative z-10 border-b border-border/40 bg-background/60 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary">
              <Activity className="h-5 w-5 text-primary-foreground" />
            </div>
            <span className="text-lg font-bold tracking-tight">Axonnic</span>
          </div>
          <Button onClick={handleDemoLogin} size="sm">
            Demo Login
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Hero */}
      <main className="relative z-10 flex-1 flex items-center justify-center">
        <section className="mx-auto max-w-3xl px-6 py-24 text-center">
          <h1 className="text-5xl font-bold tracking-tight sm:text-6xl">
            Axonnic
          </h1>
          <p className="mt-4 text-xl text-muted-foreground">
            Next-generation Bioelectric Platform
          </p>
          <div className="mx-auto mt-8 max-w-lg">
            <p className="text-base leading-relaxed text-muted-foreground">
              A clinical platform for real-time high-density surface
              electromyography (HD-sEMG). Capture 32-channel EMG signals, classify
              movements with AI, and manage recordings — all in one place.
            </p>
          </div>
          <div className="mt-12">
            <Button size="lg" onClick={handleDemoLogin} className="px-10 text-base">
              Launch Demo
              <ArrowRight className="ml-2 h-5 w-5" />
            </Button>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border/40 bg-background/60 backdrop-blur-md py-6">
        <div className="mx-auto max-w-3xl px-6 text-center text-xs text-muted-foreground">
          Axonnic — Next-generation Bioelectric Platform
        </div>
      </footer>
    </div>
  );
}
