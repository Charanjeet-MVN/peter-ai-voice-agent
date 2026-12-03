"use client";

import { useEffect, useRef } from "react";
import { VOICE_STATE_META } from "@/lib/voice-states";
import type { VoiceState } from "@/types/voice";

interface AudioWaveformProps {
  state: VoiceState;
  frequencyBands: number[];
  isLiveAudio: boolean;
}

const BAR_COUNT = 44;

export function AudioWaveform({
  state,
  frequencyBands,
  isLiveAudio,
}: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VoiceState>(state);
  const bandsRef = useRef<number[]>(frequencyBands);
  const liveRef = useRef<boolean>(isLiveAudio);
  const smoothedRef = useRef<number[]>(new Array<number>(BAR_COUNT).fill(0.06));

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    bandsRef.current = frequencyBands;
  }, [frequencyBands]);

  useEffect(() => {
    liveRef.current = isLiveAudio;
  }, [isLiveAudio]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width * dpr));
      const height = Math.max(1, Math.floor(rect.height * dpr));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const activeState = stateRef.current;
      const useRealSpectrum =
        liveRef.current &&
        (activeState === "listening" || activeState === "speaking");
      const liveBands = bandsRef.current;
      const meta = VOICE_STATE_META[activeState];

      phase +=
        activeState === "thinking" ||
        activeState === "transcribing" ||
        activeState === "uploading"
          ? 0.075
          : activeState === "speaking" || activeState === "listening"
            ? 0.055
            : 0.022;

      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;
      const paddingX = width * 0.04;
      const usableWidth = width - paddingX * 2;
      const slot = usableWidth / BAR_COUNT;
      const barWidth = Math.max(2 * dpr, slot * 0.48);

      ctx.beginPath();
      ctx.moveTo(paddingX, midY);
      ctx.lineTo(width - paddingX, midY);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();

      for (let i = 0; i < BAR_COUNT; i++) {
        const centerDist = Math.abs(i - (BAR_COUNT - 1) / 2) / (BAR_COUNT / 2);
        const bell = Math.cos((centerDist * Math.PI) / 2);

        let target = 0.06;

        if (useRealSpectrum && liveBands.length > 0) {
          const mirrorIndex = Math.floor(centerDist * (liveBands.length - 1));
          const raw = liveBands[mirrorIndex] ?? 0;
          target = 0.07 + raw * 0.9 * (0.45 + 0.55 * bell);
        } else if (
          activeState === "thinking" ||
          activeState === "transcribing" ||
          activeState === "uploading"
        ) {
          const pulse = Math.sin(i * 0.42 - phase * 1.6);
          target = 0.08 + (0.24 + 0.2 * pulse) * bell;
        } else {
          const gentle = Math.sin(i * 0.22 + phase);
          target = 0.05 + Math.abs(gentle) * 0.09 * bell;
        }

        smoothedRef.current[i] += (target - smoothedRef.current[i]) * 0.26;
        const val = smoothedRef.current[i];

        const barHeight = Math.max(4 * dpr, val * (height * 0.82));
        const x = paddingX + i * slot + (slot - barWidth) / 2;
        const y = midY - barHeight / 2;

        const barGrad = ctx.createLinearGradient(x, y, x, y + barHeight);
        barGrad.addColorStop(0, `${meta.accentHex}cc`);
        barGrad.addColorStop(0.5, `${meta.accentHex}ff`);
        barGrad.addColorStop(1, `${meta.secondaryHex}aa`);

        ctx.fillStyle = barGrad;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const telemetryLabel =
    state === "listening" && isLiveAudio
      ? "MICROPHONE AUDIO CAPTURE · LIVE"
      : state === "speaking" && isLiveAudio
        ? "SARVAM BULBUL PLAYBACK · LIVE"
        : state === "uploading"
          ? "UPLOADING AUDIO TO SERVER"
          : state === "transcribing"
            ? "SARVAM SAARAS STT · PROCESSING"
            : state === "thinking"
              ? "GOOGLE GEMINI · REASONING"
              : "AUDIO PIPELINE · READY";

  return (
    <div className="relative w-full max-w-md px-2">
      <div className="relative overflow-hidden rounded-2xl border border-slate-800/70 bg-slate-950/45 px-3 py-2.5 backdrop-blur-md">
        <canvas
          ref={canvasRef}
          aria-label="Real-time audio waveform visualizer"
          className="h-14 w-full"
        />
        <div className="mt-1 flex items-center justify-between px-1 font-mono text-[10px] tracking-wider text-slate-500">
          <span>{telemetryLabel}</span>
          <span>{state.toUpperCase()}</span>
        </div>
      </div>
    </div>
  );
}
