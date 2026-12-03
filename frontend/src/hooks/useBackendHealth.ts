"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL, fetchBackendHealth } from "@/lib/api";
import type { BackendHealth } from "@/types/voice";

export type ConnectionStatus =
  | "checking"
  | "connected"
  | "offline"
  | "unconfigured";

export function useBackendHealth(pollIntervalMs = 15000) {
  const [status, setStatus] = useState<ConnectionStatus>(
    API_BASE_URL ? "checking" : "unconfigured"
  );
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(
    API_BASE_URL
      ? null
      : "NEXT_PUBLIC_API_BASE_URL is not configured."
  );
  const [refreshToken, setRefreshToken] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    setStatus(API_BASE_URL ? "checking" : "unconfigured");
    setRefreshToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!API_BASE_URL) {
      return;
    }

    let active = true;

    const runCheck = async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await fetchBackendHealth(controller.signal);
        if (!active) return;
        setHealth(result.health);
        setLatencyMs(result.latencyMs);
        setStatus("connected");
        setError(null);
      } catch (err) {
        if (!active || (err as Error).name === "AbortError") return;
        setStatus("offline");
        setLatencyMs(null);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to reach FastAPI backend"
        );
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runCheck();
    }, 0);

    const pollTimer = window.setInterval(() => {
      void runCheck();
    }, pollIntervalMs);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(pollTimer);
      abortRef.current?.abort();
    };
  }, [pollIntervalMs, refreshToken]);

  return {
    status,
    health,
    latencyMs,
    error,
    refresh,
  };
}
