export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    token?: string | null;
  } = {}
): Promise<T> {
  const { method = 'POST', body, token } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(path, {
    method,
    headers,
    body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body ?? {}),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function formatClockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatRelativeTime(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return 'never';
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 2592000) return `${Math.floor(sec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function makeDmRoomId(uidA: number, uidB: number): string {
  const a = Math.min(uidA, uidB);
  const b = Math.max(uidA, uidB);
  return `dm:${a}:${b}`;
}

export function generateClientId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

// WebAudio Ringtone Synthesizer
let sharedAudioCtx: AudioContext | null = null;
let ringTimer: ReturnType<typeof setInterval> | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (Ctx) {
      try {
        sharedAudioCtx = new Ctx();
      } catch {
        return null;
      }
    }
  }
  return sharedAudioCtx;
}

export function unlockAudioContext() {
  const ctx = getAudioCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function playTone(freq: number, durationSec: number, gainVal = 0.1) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = gainVal;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    gain.gain.setTargetAtTime(0, ctx.currentTime + Math.max(0.05, durationSec - 0.06), 0.03);
    osc.stop(ctx.currentTime + durationSec);
  } catch {
    // ignore
  }
}

export function startRingtone(kind: 'in' | 'out') {
  stopRingtone();
  const trigger =
    kind === 'in'
      ? () => {
          playTone(523.25, 0.32, 0.11);
          setTimeout(() => playTone(659.25, 0.38, 0.11), 380);
          if (navigator.vibrate) navigator.vibrate([260, 140, 260]);
        }
      : () => {
          playTone(425, 1.0, 0.06);
        };
  trigger();
  ringTimer = setInterval(trigger, kind === 'in' ? 2500 : 3400);
}

export function stopRingtone() {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(0);
  }
}
