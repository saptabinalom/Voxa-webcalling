import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Trash2, Lock } from 'lucide-react';
import { formatDuration, generateClientId, unlockAudioContext } from '../utils/api';

interface VoiceRecorderProps {
  token: string;
  room: string;
  onError: (msg: string) => void;
  onRecordingStateChange: (recording: boolean) => void;
}

const WAVE_BARS = 32;

function compressWave(levels: number[]): string {
  if (!levels.length) return '';
  const out: number[] = [];
  for (let i = 0; i < WAVE_BARS; i++) {
    const s = Math.floor((i * levels.length) / WAVE_BARS);
    const e = Math.max(s + 1, Math.floor(((i + 1) * levels.length) / WAVE_BARS));
    let max = 0;
    for (let j = s; j < e && j < levels.length; j++) {
      if (levels[j] > max) max = levels[j];
    }
    out.push(max);
  }
  const peak = Math.max(0.05, ...out);
  return out.map((v) => Math.round(Math.max(10, Math.pow(v / peak, 0.8) * 100))).join(',');
}

export function VoiceRecorder({ token, room, onError, onRecordingStateChange }: VoiceRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [locked, setLocked] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sending, setSending] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const levelsRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(0);
  const cancelFlagRef = useRef<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const holdRef = useRef<{ t: number; x: number; up: boolean; cx: boolean } | null>(null);
  const startingRef = useRef<boolean>(false);

  useEffect(() => {
    onRecordingStateChange(recording);
  }, [recording, onRecordingStateChange]);

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, []);

  function cleanupAudio() {
    if (timerRef.current) clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    try {
      sourceRef.current?.disconnect();
    } catch {}
    try {
      audioCtxRef.current?.close();
    } catch {}
    sourceRef.current = null;
    analyserRef.current = null;
    audioCtxRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function startWaveformLoop(stream: MediaStream) {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth || 160;
    const H = cv.clientHeight || 32;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    let buf: Uint8Array<ArrayBuffer> | null = null;
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ac = new Ctx();
      audioCtxRef.current = ac;
      const src = ac.createMediaStreamSource(stream);
      const an = ac.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      sourceRef.current = src;
      analyserRef.current = an;
      buf = new Uint8Array(an.fftSize);
    } catch {
      analyserRef.current = null;
    }

    const bw = 3;
    const step = 6;
    const n = Math.max(8, Math.ceil(W / step));
    const hist = new Array(n).fill(0);
    const SP = 55;
    const cy = H / 2;
    let last = performance.now();
    let acc = 0;
    let pk = 0;

    const loop = (t: number) => {
      rafRef.current = requestAnimationFrame(loop);
      acc += t - last;
      last = t;
      let lv = 0.12 + Math.random() * 0.25;
      const an = analyserRef.current;
      if (an && buf && audioCtxRef.current?.state === 'running') {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        lv = Math.min(1, Math.sqrt(sum / buf.length) * 3.4);
      }
      pk = Math.max(pk, lv);
      while (acc >= SP) {
        acc -= SP;
        hist.shift();
        hist.push(pk);
        levelsRef.current.push(pk);
        pk = 0;
      }
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = bw;
      ctx.lineCap = 'round';
      const off = (acc / SP) * step;
      const drawBar = (x: number, v: number) => {
        const h = Math.max(bw, Math.pow(v, 0.75) * H * 0.9) - bw;
        ctx.beginPath();
        ctx.moveTo(x, cy - h / 2);
        ctx.lineTo(x, cy + h / 2);
        ctx.stroke();
      };
      hist.forEach((v, i) => drawBar(i * step + bw - off, v));
      drawBar(n * step + bw - off, pk);
    };
    rafRef.current = requestAnimationFrame(loop);
  }

  async function uploadVoice(blob: Blob, dur: number, wave: string) {
    setSending(true);
    try {
      const res = await fetch('/api/voice', {
        method: 'POST',
        headers: {
          'Content-Type': blob.type.split(';')[0] || 'audio/webm',
          Authorization: `Bearer ${token}`,
          'X-Room': room,
          'X-Mid': generateClientId(),
          'X-Dur': String(Math.round(dur)),
          'X-Wave': wave,
        },
        body: blob,
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not send voice message');
      }
    } catch (err: any) {
      onError(err?.message || 'Could not send voice message');
    } finally {
      setSending(false);
    }
  }

  async function startRec(): Promise<boolean> {
    if (mediaRecRef.current || startingRef.current) return false;
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      onError('Voice recording is not supported in this browser');
      return false;
    }
    startingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      const mimeType =
        ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) =>
          MediaRecorder.isTypeSupported(m)
        ) || '';

      const rec = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 96000 } : { audioBitsPerSecond: 96000 }
      );
      mediaRecRef.current = rec;
      chunksRef.current = [];
      levelsRef.current = [];
      cancelFlagRef.current = false;

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      rec.onstop = () => {
        const dur = (Date.now() - startTimeRef.current) / 1000;
        const type = rec.mimeType || mimeType || 'audio/webm';
        const lv = [...levelsRef.current];
        const wasCanceled = cancelFlagRef.current;
        const chunks = [...chunksRef.current];

        cleanupAudio();
        mediaRecRef.current = null;
        setRecording(false);
        setLocked(false);
        setCanceling(false);
        setElapsedSec(0);

        if (wasCanceled) return;
        if (dur < 0.8 || !chunks.length) {
          onError('Recording too short');
          return;
        }
        uploadVoice(new Blob(chunks, { type }), dur, compressWave(lv));
      };

      rec.start(250);
      startTimeRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);
      setCanceling(false);
      requestAnimationFrame(() => startWaveformLoop(stream));

      timerRef.current = setInterval(() => {
        const s = (Date.now() - startTimeRef.current) / 1000;
        setElapsedSec(s);
        if (s >= 180) stopRec(false);
      }, 250);

      startingRef.current = false;
      return true;
    } catch {
      cleanupAudio();
      startingRef.current = false;
      onError('Allow microphone access to send voice messages');
      return false;
    }
  }

  function stopRec(cancel: boolean) {
    if (!mediaRecRef.current) return;
    cancelFlagRef.current = cancel;
    try {
      mediaRecRef.current.stop();
    } catch {
      // ignore
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    if (recording || startingRef.current || sending) return;
    unlockAudioContext();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const h = { t: Date.now(), x: e.clientX, up: false, cx: false };
    holdRef.current = h;
    startRec().then((ok) => {
      if (!ok) {
        if (holdRef.current === h) holdRef.current = null;
        return;
      }
      if (h.up && holdRef.current === h) {
        setLocked(true);
        holdRef.current = null;
      }
    });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const h = holdRef.current;
    if (!h || !mediaRecRef.current) return;
    const cx = e.clientX - h.x < -70;
    if (cx !== h.cx) {
      h.cx = cx;
      setCanceling(cx);
    }
  }

  function handlePointerUp(cancel: boolean) {
    const h = holdRef.current;
    if (!h) return;
    h.up = true;
    if (!mediaRecRef.current) return;
    holdRef.current = null;
    if (h.cx || cancel) {
      stopRec(true);
    } else if (Date.now() - h.t >= 550) {
      stopRec(false);
    } else {
      setLocked(true);
    }
  }

  if (recording) {
    return (
      <div className="flex-1 flex items-center gap-2.5 h-11 px-3 rounded-full bg-violet-50 dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20">
        {locked ? (
          <button
            type="button"
            onClick={() => stopRec(true)}
            aria-label="Discard recording"
            className="w-8 h-8 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        ) : null}
        <span className="w-2.5 h-2.5 rounded-full bg-[#e879f9] animate-pulse shrink-0" />
        <span className="font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-[#f5f3ff] min-w-[40px]">
          {formatDuration(elapsedSec)}
        </span>
        <div className="flex-1 min-w-0 h-8">
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
        {!locked ? (
          <span
            className={`text-xs whitespace-nowrap shrink-0 flex items-center gap-1 ${
              canceling ? 'text-rose-500 font-medium' : 'text-slate-500 dark:text-[#9c92bc]'
            }`}
          >
            <Lock className="w-3 h-3" />
            {canceling ? 'Release to cancel' : 'Slide to cancel'}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => stopRec(false)}
            aria-label="Send voice message"
            className="w-9 h-9 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9333ea] text-white flex items-center justify-center hover:from-[#6d28d9] hover:to-[#7e22ce] transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={sending}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => handlePointerUp(false)}
      onPointerCancel={() => handlePointerUp(true)}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Record voice message (tap to lock or hold to record)"
      title="Tap to record or hold & release to send"
      className="w-11 h-11 rounded-full flex items-center justify-center bg-gradient-to-br from-[#7c3aed] to-[#9333ea] text-white hover:from-[#6d28d9] hover:to-[#7e22ce] shadow-md shadow-violet-600/25 active:scale-95 transition-all shrink-0 touch-none select-none disabled:opacity-50"
    >
      <Mic className="w-5 h-5" />
    </button>
  );
}
