"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const BAND_COUNT = 36;
const EMPTY_BANDS = new Array<number>(BAND_COUNT).fill(0);

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

function selectSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

export interface RecordedAudioResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  peakLevel: number;
}

export function useVoiceRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [frequencyBands, setFrequencyBands] = useState<number[]>(EMPTY_BANDS);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const peakLevelRef = useRef<number>(0);
  const stoppingRef = useRef<boolean>(false);

  const cleanupStreams = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    recorderRef.current = null;
    setIsRecording(false);
    setAudioLevel(0);
    setFrequencyBands(EMPTY_BANDS);
  }, []);

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (isRecording || isRequesting) return isRecording;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setMicError("Microphone capture is unavailable in this browser context.");
      return false;
    }

    if (typeof MediaRecorder === "undefined") {
      setMicError(
        "Audio recording (MediaRecorder) is not supported in this browser. Use text input below."
      );
      return false;
    }

    setIsRequesting(true);
    setMicError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);

      const mimeType = selectSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      recorderRef.current = recorder;
      startedAtRef.current = performance.now();
      peakLevelRef.current = 0;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / (dataArray.length * 255);
        const boosted = Math.min(1, avg * 2.15);
        if (boosted > peakLevelRef.current) {
          peakLevelRef.current = boosted;
        }
        setAudioLevel(boosted);

        const bands: number[] = [];
        const step = Math.max(1, Math.floor(dataArray.length / BAND_COUNT));
        for (let i = 0; i < BAND_COUNT; i++) {
          const val = dataArray[Math.min(dataArray.length - 1, i * step)] / 255;
          bands.push(Math.min(1, val * 1.35));
        }
        setFrequencyBands(bands);
        rafRef.current = requestAnimationFrame(tick);
      };

      recorder.start(200);
      setIsRecording(true);
      setIsRequesting(false);
      rafRef.current = requestAnimationFrame(tick);
      return true;
    } catch (err) {
      cleanupStreams();
      setIsRequesting(false);
      const rawMessage =
        err instanceof Error ? err.message : "Microphone access failed.";
      if (
        rawMessage.toLowerCase().includes("denied") ||
        rawMessage.toLowerCase().includes("notallowed")
      ) {
        setMicError(
          "Microphone permission was denied. Allow microphone access or use the text input fallback."
        );
      } else {
        setMicError(rawMessage);
      }
      return false;
    }
  }, [cleanupStreams, isRecording, isRequesting]);

  const stopRecording =
    useCallback(async (): Promise<RecordedAudioResult | null> => {
      if (stoppingRef.current) return null;
      const recorder = recorderRef.current;
      if (!recorder) {
        cleanupStreams();
        return null;
      }

      stoppingRef.current = true;
      const durationMs = Math.max(0, performance.now() - startedAtRef.current);
      const peakLevel = peakLevelRef.current;
      const mimeType = recorder.mimeType || "audio/webm";

      return await new Promise<RecordedAudioResult | null>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: mimeType });
          chunksRef.current = [];
          stoppingRef.current = false;
          cleanupStreams();
          resolve({
            blob,
            mimeType,
            durationMs,
            peakLevel,
          });
        };
        recorder.onerror = () => {
          chunksRef.current = [];
          stoppingRef.current = false;
          cleanupStreams();
          setMicError("Audio recording encountered an error.");
          resolve(null);
        };

        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          } else {
            stoppingRef.current = false;
            cleanupStreams();
            resolve(null);
          }
        } catch {
          stoppingRef.current = false;
          cleanupStreams();
          resolve(null);
        }
      });
    }, [cleanupStreams]);

  const cancelRecording = useCallback(() => {
    const recorder = recorderRef.current;
    chunksRef.current = [];
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        // ignore stop race
      }
    }
    cleanupStreams();
  }, [cleanupStreams]);

  useEffect(() => {
    return () => {
      cancelRecording();
    };
  }, [cancelRecording]);

  return {
    isRecording,
    isRequesting,
    micError,
    audioLevel,
    frequencyBands,
    startRecording,
    stopRecording,
    cancelRecording,
    clearMicError: () => setMicError(null),
  };
}

