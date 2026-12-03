"use client";

import { useEffect, useRef } from "react";
import { VOICE_STATE_META } from "@/lib/voice-states";
import type { VoiceState } from "@/types/voice";

interface VoiceOrbProps {
  state: VoiceState;
  audioLevel: number;
  isMicActive?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export function VoiceOrb({
  state,
  audioLevel,
  isMicActive = false,
  disabled = false,
  onClick,
}: VoiceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VoiceState>(state);
  const levelRef = useRef<number>(audioLevel);
  const smoothLevelRef = useRef<number>(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    levelRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let t = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width * dpr));
      const height = Math.max(1, Math.floor(rect.height * dpr));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const activeState = stateRef.current;
      const targetEnergy =
        activeState === "listening" || activeState === "speaking"
          ? Math.max(0.16, levelRef.current)
          : activeState === "uploading" ||
              activeState === "transcribing" ||
              activeState === "thinking"
            ? 0.34 + 0.12 * Math.sin(t * 3.1)
            : activeState === "completed"
              ? 0.22
              : activeState === "error" || activeState === "interrupted"
                ? 0.14
                : 0.09 + 0.03 * Math.sin(t * 1.4);

      smoothLevelRef.current += (targetEnergy - smoothLevelRef.current) * 0.16;
      const energy = smoothLevelRef.current;

      const speed =
        activeState === "thinking" ||
        activeState === "transcribing" ||
        activeState === "uploading"
          ? 0.045
          : activeState === "speaking"
            ? 0.036 + energy * 0.024
            : activeState === "listening"
              ? 0.028 + energy * 0.022
              : 0.014;
      t += speed;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(cx, cy) * 0.88;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      const baseGrad = ctx.createRadialGradient(
        cx - radius * 0.22,
        cy - radius * 0.28,
        radius * 0.08,
        cx,
        cy,
        radius
      );
      baseGrad.addColorStop(0, "rgba(18, 42, 78, 0.95)");
      baseGrad.addColorStop(0.58, "rgba(7, 17, 38, 0.96)");
      baseGrad.addColorStop(1, "rgba(3, 7, 18, 0.98)");
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, width, height);

      const blobs =
        activeState === "thinking" ||
        activeState === "transcribing" ||
        activeState === "uploading"
          ? [
              { angle: t * 1.6, dist: 0.3, r: 0.65, color: "rgba(96, 165, 250, 0.44)" },
              { angle: -t * 1.9 + 2.1, dist: 0.32, r: 0.58, color: "rgba(45, 212, 191, 0.42)" },
              { angle: t * 0.9 + 4.2, dist: 0.18, r: 0.5, color: "rgba(129, 140, 248, 0.34)" },
            ]
          : activeState === "speaking"
            ? [
                { angle: t * 1.3, dist: 0.2 + energy * 0.18, r: 0.72, color: "rgba(34, 211, 238, 0.54)" },
                { angle: t * 1.3 + 2.2, dist: 0.24, r: 0.6, color: "rgba(56, 189, 248, 0.48)" },
                { angle: -t * 1.1 + 4.1, dist: 0.15, r: 0.46, color: "rgba(224, 242, 254, 0.28)" },
              ]
            : activeState === "listening"
              ? [
                  { angle: t * 1.1, dist: 0.18 + energy * 0.18, r: 0.68, color: "rgba(0, 229, 255, 0.5)" },
                  { angle: -t * 0.9 + 2.8, dist: 0.22, r: 0.56, color: "rgba(14, 165, 233, 0.42)" },
                  { angle: t * 0.7 + 4.8, dist: 0.12, r: 0.44, color: "rgba(165, 243, 252, 0.26)" },
                ]
              : activeState === "error"
                ? [
                    { angle: t * 0.8, dist: 0.2, r: 0.58, color: "rgba(251, 113, 133, 0.36)" },
                    { angle: -t * 0.7 + 3.0, dist: 0.16, r: 0.48, color: "rgba(225, 29, 72, 0.28)" },
                  ]
                : activeState === "completed"
                  ? [
                      { angle: t * 0.7, dist: 0.18, r: 0.62, color: "rgba(52, 211, 153, 0.38)" },
                      { angle: -t * 0.6 + 2.6, dist: 0.18, r: 0.52, color: "rgba(34, 211, 238, 0.26)" },
                    ]
                  : activeState === "interrupted"
                    ? [
                        { angle: t * 0.7, dist: 0.18, r: 0.56, color: "rgba(251, 191, 36, 0.32)" },
                        { angle: -t * 0.5 + 3.1, dist: 0.16, r: 0.48, color: "rgba(34, 211, 238, 0.22)" },
                      ]
                    : [
                        { angle: t * 0.65, dist: 0.16, r: 0.58, color: "rgba(34, 211, 238, 0.3)" },
                        { angle: -t * 0.5 + 3.1, dist: 0.2, r: 0.52, color: "rgba(59, 130, 246, 0.26)" },
                      ];

      ctx.globalCompositeOperation = "screen";
      for (const blob of blobs) {
        const bx = cx + Math.cos(blob.angle) * radius * blob.dist;
        const by = cy + Math.sin(blob.angle) * radius * blob.dist;
        const br = radius * (blob.r + energy * 0.18);
        const grad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        grad.addColorStop(0, blob.color);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      const ribbonCount = activeState === "standby" ? 2 : 3;
      for (let rIdx = 0; rIdx < ribbonCount; rIdx++) {
        ctx.beginPath();
        const phase = t * (1.8 + rIdx * 0.55) + rIdx * 1.4;
        const amp = radius * (0.05 + energy * 0.2) * (1 - rIdx * 0.18);
        const freq = 2.4 + rIdx * 0.8;

        for (let px = -radius; px <= radius; px += 3) {
          const norm = px / radius;
          const envelope = Math.cos((norm * Math.PI) / 2);
          const py =
            Math.sin(norm * freq + phase) * amp * envelope +
            Math.cos(norm * (freq * 1.7) - phase * 1.3) * (amp * 0.45) * envelope;
          const x = cx + px;
          const y = cy + py;
          if (px === -radius) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.lineWidth = (1.6 - rIdx * 0.3) * dpr;
        ctx.strokeStyle =
          rIdx === 0
            ? `rgba(165, 243, 252, ${0.42 + energy * 0.45})`
            : `rgba(56, 189, 248, ${0.26 + energy * 0.35})`;
        ctx.stroke();
      }

      ctx.globalCompositeOperation = "source-over";
      const rimGrad = ctx.createRadialGradient(
        cx,
        cy,
        radius * 0.72,
        cx,
        cy,
        radius
      );
      rimGrad.addColorStop(0, "rgba(34, 211, 238, 0)");
      rimGrad.addColorStop(
        0.88,
        `rgba(34, 211, 238, ${0.14 + energy * 0.24})`
      );
      rimGrad.addColorStop(
        1,
        `rgba(186, 230, 253, ${0.32 + energy * 0.3})`
      );
      ctx.fillStyle = rimGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const meta = VOICE_STATE_META[state];
  const dynamicScale =
    state === "listening" || state === "speaking"
      ? 1 + audioLevel * 0.08
      : state === "thinking" ||
          state === "transcribing" ||
          state === "uploading"
        ? 1.015
        : 1;

  return (
    <div className="relative flex items-center justify-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-72 w-72 rounded-full blur-3xl transition-all duration-700 sm:h-88 sm:w-88"
        style={{
          background: `radial-gradient(circle, ${meta.accentHex}30 0%, ${meta.secondaryHex}18 45%, transparent 72%)`,
          transform: `scale(${1 + (state === "listening" || state === "speaking" ? audioLevel * 0.28 : 0)})`,
        }}
      />

      {(state === "listening" || state === "speaking") && (
        <>
          <span
            aria-hidden="true"
            className="animate-peter-pulse-ring pointer-events-none absolute h-56 w-56 rounded-full border border-cyan-400/30 sm:h-68 sm:w-68"
          />
          <span
            aria-hidden="true"
            className="animate-peter-pulse-ring pointer-events-none absolute h-56 w-56 rounded-full border border-sky-400/20 sm:h-68 sm:w-68"
            style={{ animationDelay: "1.1s" }}
          />
        </>
      )}

      <svg
        aria-hidden="true"
        viewBox="0 0 320 320"
        className={`pointer-events-none absolute h-68 w-68 sm:h-80 sm:w-80 ${
          state === "thinking" ||
          state === "transcribing" ||
          state === "uploading"
            ? "animate-peter-spin-fast"
            : "animate-peter-spin"
        }`}
      >
        <circle
          cx="160"
          cy="160"
          r="146"
          fill="none"
          stroke={meta.accentHex}
          strokeOpacity={state === "standby" ? 0.16 : 0.36}
          strokeWidth="1"
          strokeDasharray={
            state === "thinking" ||
            state === "transcribing" ||
            state === "uploading"
              ? "24 18 6 18"
              : "4 10"
          }
        />
        <circle
          cx="160"
          cy="160"
          r="134"
          fill="none"
          stroke={meta.secondaryHex}
          strokeOpacity={state === "standby" ? 0.1 : 0.24}
          strokeWidth="1"
          strokeDasharray="64 140"
        />
      </svg>

      <svg
        aria-hidden="true"
        viewBox="0 0 320 320"
        className={`pointer-events-none absolute h-64 w-64 transition-opacity duration-500 sm:h-76 sm:w-76 ${
          state === "thinking" ||
          state === "transcribing" ||
          state === "uploading" ||
          state === "speaking"
            ? "animate-peter-spin-reverse opacity-90"
            : "opacity-25"
        }`}
      >
        <circle
          cx="160"
          cy="160"
          r="128"
          fill="none"
          stroke={meta.accentHex}
          strokeOpacity={0.38}
          strokeWidth="1.4"
          strokeDasharray="42 220"
          strokeLinecap="round"
        />
      </svg>

      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        aria-label={`PETER voice orb — currently ${meta.label}.`}
        className="group relative flex h-52 w-52 cursor-pointer items-center justify-center rounded-full border border-cyan-300/20 bg-slate-950/60 shadow-[0_0_60px_rgba(34,211,238,0.18),inset_0_0_32px_rgba(34,211,238,0.14)] backdrop-blur-xl transition-transform duration-300 hover:border-cyan-300/40 active:scale-[0.97] disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 sm:h-62 sm:w-62"
        style={{
          transform: `scale(${dynamicScale})`,
        }}
      >
        <canvas ref={canvasRef} className="h-full w-full rounded-full" />

        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-[family-name:var(--font-display)] text-[11px] font-medium tracking-[0.34em] text-cyan-100/80 transition-opacity duration-300 group-hover:text-cyan-50">
            PETER
          </span>
          <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.24em] text-cyan-300/70">
            {isMicActive && state === "listening"
              ? "Live Input"
              : state === "speaking"
                ? "Audio Output"
                : meta.label}
          </span>
        </span>
      </button>
    </div>
  );
}
