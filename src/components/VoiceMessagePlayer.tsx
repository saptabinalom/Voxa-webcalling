import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration } from '../utils/api';

interface VoiceMessagePlayerProps {
  audioId: number;
  mid: string;
  durationSec: number;
  waveStr?: string;
  token: string;
  isOwn: boolean;
  onError: (msg: string) => void;
}

const BAR_COUNT = 32;
let activeAudioEl: HTMLAudioElement | null = null;

function buildWaveBars(mid: string, waveStr?: string): number[] {
  if (waveStr) {
    const parsed = waveStr
      .split(',')
      .map(Number)
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (parsed.length >= 8) {
      return parsed;
    }
  }
  let h = 0;
  for (let i = 0; i < mid.length; i++) {
    h = (h * 31 + mid.charCodeAt(i)) | 0;
  }
  return Array.from({ length: BAR_COUNT }, (_, i) => {
    h = (Math.imul(h, 1103515245) + 12345) | 0;
    const r = ((h >>> 16) & 255) / 255;
    return 22 + Math.round(Math.abs(Math.sin(i * 0.55 + r * 3)) * 55 + r * 20);
  });
}

export function VoiceMessagePlayer({
  audioId,
  mid,
  durationSec,
  waveStr,
  token,
  isOwn,
  onError,
}: VoiceMessagePlayerProps) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number>(0);
  const seekingRef = useRef<boolean>(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  const bars = useMemo(() => buildWaveBars(mid, waveStr), [mid, waveStr]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        if (activeAudioEl === audioRef.current) {
          activeAudioEl = null;
        }
        audioRef.current = null;
      }
    };
  }, []);

  function getTotalDuration(a: HTMLAudioElement | null): number {
    if (a && Number.isFinite(a.duration) && a.duration > 0) return a.duration;
    return durationSec || 1;
  }

  function startLoop(a: HTMLAudioElement) {
    cancelAnimationFrame(rafRef.current);
    const step = () => {
      if (!a || a.paused) return;
      const tot = getTotalDuration(a);
      setProgress(Math.min(1, a.currentTime / tot));
      setCurrentTime(a.currentTime);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }

  function ensureAudio(): HTMLAudioElement {
    if (audioRef.current) return audioRef.current;
    const a = new Audio(`/api/audio/${audioId}?t=${encodeURIComponent(token)}`);
    a.preload = 'auto';
    a.onplay = () => {
      setPlaying(true);
      startLoop(a);
    };
    a.onpause = () => {
      if (!a.ended) {
        setPlaying(false);
        cancelAnimationFrame(rafRef.current);
      }
    };
    a.onended = () => {
      cancelAnimationFrame(rafRef.current);
      setPlaying(false);
      setProgress(0);
      setCurrentTime(0);
    };
    a.onerror = () => {
      cancelAnimationFrame(rafRef.current);
      setPlaying(false);
      setProgress(0);
      setCurrentTime(0);
      onError('Could not play this voice message');
    };
    audioRef.current = a;
    return a;
  }

  function togglePlay(e: React.MouseEvent) {
    e.stopPropagation();
    const a = ensureAudio();
    if (a.paused) {
      if (activeAudioEl && activeAudioEl !== a) {
        activeAudioEl.pause();
      }
      activeAudioEl = a;
      a.play().catch(() => onError('Could not play this voice message'));
    } else {
      a.pause();
    }
  }

  function seekToClientX(clientX: number) {
    const el = barRef.current;
    const a = audioRef.current;
    if (!el || !a) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const tot = getTotalDuration(a);
    a.currentTime = tot * ratio;
    setProgress(ratio);
    setCurrentTime(a.currentTime);
  }

  const litCount = Math.round(progress * bars.length);

  return (
    <div className="flex items-center gap-2.5 min-w-[215px] max-w-[280px] py-0.5">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-[#7c3aed] text-white hover:bg-[#6d28d9]'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div
        ref={barRef}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (!audioRef.current) ensureAudio();
          seekingRef.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          seekToClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (seekingRef.current) seekToClientX(e.clientX);
        }}
        onPointerUp={() => {
          seekingRef.current = false;
        }}
        onPointerCancel={() => {
          seekingRef.current = false;
        }}
        className="flex-1 h-7 flex items-center gap-[2px] cursor-pointer touch-pan-y overflow-hidden"
      >
        {bars.map((val, idx) => {
          const active = idx < litCount;
          return (
            <span
              key={idx}
              style={{ height: `${Math.max(14, Math.min(100, val))}%` }}
              className={`flex-1 min-w-[2px] rounded-full transition-colors ${
                active
                  ? isOwn
                    ? 'bg-white'
                    : 'bg-[#8b5cf6]'
                  : isOwn
                  ? 'bg-white/35'
                  : 'bg-violet-400/35 dark:bg-white/25'
              }`}
            />
          );
        })}
      </div>

      <span
        className={`font-mono text-[11px] tabular-nums min-w-[32px] text-right ${
          isOwn ? 'text-white/85' : 'text-slate-500 dark:text-[#8696a0]'
        }`}
      >
        {formatDuration(playing || currentTime > 0 ? currentTime : durationSec)}
      </span>
    </div>
  );
}
