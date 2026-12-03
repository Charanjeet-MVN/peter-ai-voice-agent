"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const BAND_COUNT = 36;
const EMPTY_BANDS = new Array<number>(BAND_COUNT).fill(0);

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export interface PlayAudioCallbacks {
  onPlaybackStart?: () => void;
  onPlaybackEnd?: () => void;
  onPlaybackInterrupted?: () => void;
  onPlaybackError?: (message: string) => void;
}

export function useAudioPlayback(isMuted: boolean) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [outputLevel, setOutputLevel] = useState(0);
  const [outputBands, setOutputBands] = useState<number[]>(EMPTY_BANDS);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const interruptedRef = useRef(false);
  const mutedRef = useRef(isMuted);

  useEffect(() => {
    mutedRef.current = isMuted;
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isMuted ? 0 : 1;
    }
  }, [isMuted]);

  const stopMetering = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsPlaying(false);
    setOutputLevel(0);
    setOutputBands(EMPTY_BANDS);
  }, []);

  const stopPlayback = useCallback(
    (asInterruption = false) => {
      interruptedRef.current = asInterruption;
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch {
          // already stopped
        }
        sourceNodeRef.current = null;
      }
      stopMetering();
    },
    [stopMetering]
  );

  const playBase64Audio = useCallback(
    async (audioBase64: string, callbacks?: PlayAudioCallbacks): Promise<void> => {
      stopPlayback(false);
      interruptedRef.current = false;

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;

        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume();
        }

        const buffer = decodeBase64ToArrayBuffer(audioBase64);
        const audioBuffer = await ctx.decodeAudioData(buffer);

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;

        const gainNode = ctx.createGain();
        gainNode.gain.value = mutedRef.current ? 0 : 1;

        source.connect(analyser);
        analyser.connect(gainNode);
        gainNode.connect(ctx.destination);

        sourceNodeRef.current = source;
        analyserRef.current = analyser;
        gainNodeRef.current = gainNode;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!analyserRef.current || !sourceNodeRef.current) return;
          analyserRef.current.getByteFrequencyData(dataArray);

          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i];
          }
          const avg = sum / (dataArray.length * 255);
          setOutputLevel(Math.min(1, avg * 2.2));

          const bands: number[] = [];
          const step = Math.max(1, Math.floor(dataArray.length / BAND_COUNT));
          for (let i = 0; i < BAND_COUNT; i++) {
            const val = dataArray[Math.min(dataArray.length - 1, i * step)] / 255;
            bands.push(Math.min(1, val * 1.4));
          }
          setOutputBands(bands);
          rafRef.current = requestAnimationFrame(tick);
        };

        source.onended = () => {
          const wasInterrupted = interruptedRef.current;
          sourceNodeRef.current = null;
          analyserRef.current = null;
          stopMetering();
          if (wasInterrupted) {
            callbacks?.onPlaybackInterrupted?.();
          } else {
            callbacks?.onPlaybackEnd?.();
          }
        };

        setIsPlaying(true);
        callbacks?.onPlaybackStart?.();
        source.start(0);
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        stopMetering();
        const message =
          err instanceof Error
            ? `Audio playback failed: ${err.message}`
            : "Unable to play generated Sarvam audio.";
        callbacks?.onPlaybackError?.(message);
      }
    },
    [stopMetering, stopPlayback]
  );

  useEffect(() => {
    return () => {
      stopPlayback(false);
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [stopPlayback]);

  return {
    isPlaying,
    outputLevel,
    outputBands,
    playBase64Audio,
    stopPlayback,
  };
}

