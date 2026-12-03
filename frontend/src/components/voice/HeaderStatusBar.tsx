"use client";

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  RefreshCw,
  Server,
  WifiOff,
} from "lucide-react";
import type { ConnectionStatus } from "@/hooks/useBackendHealth";
import { API_BASE_URL } from "@/lib/api";
import type { BackendHealth } from "@/types/voice";

interface HeaderStatusBarProps {
  status: ConnectionStatus;
  health: BackendHealth | null;
  latencyMs: number | null;
  error: string | null;
  onRefreshHealth: () => void;
}

export function HeaderStatusBar({
  status,
  health,
  latencyMs,
  error,
  onRefreshHealth,
}: HeaderStatusBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const providersReady =
    status === "connected" &&
    Boolean(health?.ai_connected && health?.speech_connected);

  return (
    <header className="relative z-30 flex items-center justify-between px-4 py-4 sm:px-8">
      {/* Brand Wordmark */}
      <div className="flex items-center gap-3">
        <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-950/40 shadow-[0_0_20px_rgba(34,211,238,0.16)]">
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5 text-cyan-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
          >
            <circle cx="12" cy="12" r="7.5" strokeOpacity="0.45" />
            <circle cx="12" cy="12" r="3" className="fill-cyan-300/30" />
            <path
              d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-[family-name:var(--font-display)] text-base font-semibold tracking-[0.18em] text-slate-100">
              PETER
            </span>
            <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-cyan-300">
              Phase 2
            </span>
          </div>
          <p className="hidden text-[11px] text-slate-400 sm:block">
            Gemini Intelligence · Sarvam Saaras &amp; Bulbul Voice
          </p>
        </div>
      </div>

      {/* Backend Health & Provider Readiness Pill */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-expanded={drawerOpen}
          className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs backdrop-blur-md transition-all duration-200 ${
            status === "connected"
              ? providersReady
                ? "border-emerald-400/30 bg-emerald-950/35 text-emerald-200 hover:border-emerald-400/50"
                : "border-amber-400/35 bg-amber-950/35 text-amber-200 hover:border-amber-400/55"
              : status === "checking"
                ? "border-slate-700/70 bg-slate-900/70 text-slate-300"
                : "border-rose-400/35 bg-rose-950/40 text-rose-200 hover:border-rose-400/55"
          }`}
        >
          {status === "connected" ? (
            providersReady ? (
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            )
          ) : status === "checking" ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-300" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-rose-400" />
          )}

          <span className="font-mono text-[11px]">
            {status === "connected"
              ? providersReady
                ? `AI + Voice Ready${latencyMs ? ` · ${latencyMs}ms` : ""}`
                : `Keys Missing (${health?.missing_keys.length ?? 0})`
              : status === "checking"
                ? "Checking API..."
                : status === "unconfigured"
                  ? "API URL Missing"
                  : "API Offline"}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 opacity-70 transition-transform ${
              drawerOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {drawerOpen && (
          <div className="absolute right-0 mt-2.5 w-80 rounded-2xl border border-slate-800/90 bg-[#091226]/95 p-4 shadow-[0_24px_60px_rgba(2,6,23,0.9)] backdrop-blur-2xl sm:w-96">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-cyan-300" />
                <div>
                  <p className="text-xs font-medium text-slate-100">
                    Multi-Provider Voice Stack
                  </p>
                  <p className="font-mono text-[10px] text-slate-400">
                    {health
                      ? `${health.version} · ${health.environment}`
                      : API_BASE_URL
                        ? "Backend unreachable"
                        : "NEXT_PUBLIC_API_BASE_URL missing"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onRefreshHealth}
                title="Re-check backend health"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900/70 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {status === "unconfigured" && (
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                Configuration error:{" "}
                <code className="font-mono text-[11px] text-rose-100">
                  NEXT_PUBLIC_API_BASE_URL
                </code>{" "}
                is not set. Set this environment variable to your backend API
                base URL and redeploy or restart the frontend.
              </div>
            )}

            {status === "offline" && (
              <div className="mt-3 rounded-xl border border-rose-500/25 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
                {error || "Backend unreachable."} Verify that the backend at{" "}
                <code className="font-mono text-[11px] text-rose-100">
                  {API_BASE_URL}
                </code>{" "}
                is running and allows CORS from this origin.
              </div>
            )}

            {health && health.missing_keys.length > 0 && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
                Missing in{" "}
                <code className="font-mono text-[11px]">backend/.env</code>:{" "}
                <span className="font-mono font-medium">
                  {health.missing_keys.join(", ")}
                </span>
              </div>
            )}

            {health && (
              <div className="mt-3 space-y-1.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  Provider Services
                </p>
                {health.modules.map((mod) => (
                  <div
                    key={mod.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-800/60 bg-slate-950/45 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200">
                        {mod.name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {mod.provider}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${
                        mod.readiness === "active"
                          ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                          : "border border-amber-400/30 bg-amber-500/10 text-amber-200"
                      }`}
                    >
                      {mod.readiness === "active" ? "Active" : "Needs Key"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
