import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  HardDrive,
  Lock,
  Mic,
  ShieldAlert,
  User,
  Video,
  AlertCircle,
  Clock,
  Minus,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { getDeviceStorageStatus, requestDevicePersistence } from '../utils/deviceStore';
import { getNotificationState, requestAndTestNotifications } from '../utils/notifications';
import { UserMe } from '../types';
import { BrandMark } from './BrandMark';

export type AuthScreenMode = 'auth' | 'profile' | 'gate' | 'banned';

interface AuthGateViewProps {
  mode: AuthScreenMode;
  groupName: string;
  groupPic: string;
  token: string | null;
  me: UserMe | null;
  isEditingProfile?: boolean;
  onAuthSuccess: (token: string, me: UserMe, isNewUser: boolean) => void;
  onProfileSaved: (me: UserMe) => void;
  onProfileCancel?: () => void;
  onGateUnlocked: () => void;
  onResetToAuth: () => void;
}

type PermStatus = 'granted' | 'denied' | 'prompt' | 'na' | 'nodev' | 'chk';

export function AuthGateView({
  mode,
  groupName,
  groupPic,
  token,
  me,
  isEditingProfile = false,
  onAuthSuccess,
  onProfileSaved,
  onProfileCancel,
  onGateUnlocked,
  onResetToAuth,
}: AuthGateViewProps) {
  const [isSignUp, setIsSignUp] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [displayName, setDisplayName] = useState(me?.name || '');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    isEditingProfile && me?.av ? `/avatar/${me.id}?v=${Date.now()}` : null
  );
  const [avatarPayload, setAvatarPayload] = useState<string | null>(null);
  const [profileError, setProfileError] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);

  const [gatePassword, setGatePassword] = useState('');
  const [gateError, setGateError] = useState('');
  const [gateBusy, setGateBusy] = useState(false);

  const [perms, setPerms] = useState<{
    storage: PermStatus;
    mic: PermStatus;
    cam: PermStatus;
    ntf: PermStatus;
  }>({
    storage: 'prompt',
    mic: 'prompt',
    cam: 'prompt',
    ntf: 'prompt',
  });

  useEffect(() => {
    if (me) {
      setDisplayName(me.name || '');
      if (isEditingProfile && me.av) {
        setAvatarPreview(`/avatar/${me.id}?v=${Date.now()}`);
      }
    }
  }, [me, isEditingProfile]);

  async function checkPerm(k: 'mic' | 'cam' | 'ntf'): Promise<PermStatus> {
    if (k === 'ntf') {
      return getNotificationState();
    }
    if (!navigator.mediaDevices?.getUserMedia) return 'na';
    const name = k === 'mic' ? 'microphone' : 'camera';
    try {
      const res = await navigator.permissions.query({ name: name as PermissionName });
      if (res.state === 'denied') return 'denied';
      if (res.state === 'granted') return 'granted';
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }

  async function refreshPerms() {
    const [mic, cam, ntf, st] = await Promise.all([
      checkPerm('mic'),
      checkPerm('cam'),
      checkPerm('ntf'),
      getDeviceStorageStatus(),
    ]);
    setPerms({
      storage: st.persisted ? 'granted' : st.supported ? 'prompt' : 'na',
      mic,
      cam,
      ntf,
    });
  }

  useEffect(() => {
    if (mode === 'profile') {
      refreshPerms();
      const iv = setInterval(refreshPerms, 2500);
      return () => clearInterval(iv);
    }
  }, [mode]);

  async function requestPerm(k: 'storage' | 'mic' | 'cam' | 'ntf') {
    setProfileError('');
    try {
      if (k === 'storage') {
        const ok = await requestDevicePersistence(me?.id);
        setPerms((prev) => ({ ...prev, storage: ok ? 'granted' : 'prompt' }));
        return;
      }
      if (k === 'ntf') {
        const res = await requestAndTestNotifications(me?.id);
        setPerms((prev) => ({ ...prev, ntf: res.state }));
        if (!res.ok) setProfileError(res.message);
        return;
      } else {
        const s = await navigator.mediaDevices.getUserMedia(k === 'mic' ? { audio: true } : { video: true });
        s.getTracks().forEach((t) => t.stop());
      }
      await refreshPerms();
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        setPerms((prev) => ({ ...prev, [k]: 'nodev' }));
      } else if (err?.name === 'NotAllowedError') {
        setPerms((prev) => ({ ...prev, [k]: 'denied' }));
      }
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const cleanUser = username.trim().replace(/\s+/g, ' ');
      const d = await apiRequest<{ token: string; me: UserMe }>(
        isSignUp ? '/api/register' : '/api/login',
        { body: { username: cleanUser, password } }
      );
      onAuthSuccess(d.token, d.me, isSignUp);
    } catch (err: any) {
      if (err.message === 'banned') {
        onResetToAuth();
      } else {
        setAuthError(err.message || 'Authentication failed');
      }
    } finally {
      setAuthBusy(false);
    }
  }

  function handleAvatarPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const m = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 256, 256);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        setAvatarPayload(dataUrl);
        setAvatarPreview(dataUrl);
        setProfileError('');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      setProfileError('Could not read that image');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setProfileError('');
    setProfileBusy(true);
    try {
      const d = await apiRequest<{ me: UserMe }>('/api/profile', {
        token,
        body: { name: displayName, avatar: avatarPayload },
      });
      onProfileSaved(d.me);
    } catch (err: any) {
      setProfileError(err.message || 'Could not save profile');
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleGateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setGateError('');
    setGateBusy(true);
    try {
      await apiRequest('/api/gate', { token, body: { password: gatePassword } });
      setGatePassword('');
      onGateUnlocked();
    } catch (err: any) {
      setGateError(err.message || 'Wrong password');
    } finally {
      setGateBusy(false);
    }
  }

  return (
    <div className="min-h-dvh w-full bg-[#f6f5fa] dark:bg-[#07060b] text-[#141122] dark:text-[#f5f3ff] flex items-center justify-center p-4 sm:p-6 md:p-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 left-1/2 -translate-x-1/2 w-[720px] h-[360px] rounded-full bg-[#8b5cf6]/18 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 right-0 w-[440px] h-[280px] rounded-full bg-[#e879f9]/10 blur-3xl"
      />
      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Brand & Capabilities Panel */}
        <div className="lg:col-span-6 space-y-6 text-center lg:text-left px-1">
          <div className="inline-flex items-center gap-4">
            <BrandMark size="xl" label={groupName} />
            <div className="text-left">
              <div className="font-display text-2xl sm:text-3xl font-bold tracking-tight leading-none">{groupName}</div>
              <div className="text-xs font-medium text-violet-700 dark:text-violet-300 mt-1.5">
                Call · Connect · Chat
              </div>
            </div>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-balance leading-[1.12]">
            Seamless voice, video, and messaging across every screen.
          </h1>

          <p className="text-slate-600 dark:text-[#a89ec9] text-base leading-relaxed max-w-lg mx-auto lg:mx-0">
            Start instant one-on-one or group WebRTC calls, record live waveform voice notes, and chat seamlessly on desktop or mobile.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1 text-left max-w-lg mx-auto lg:mx-0">
            <div className="p-4 rounded-2xl bg-white/85 dark:bg-[#100d1b]/90 backdrop-blur-md border border-violet-200/70 dark:border-violet-400/15">
              <div className="flex items-center gap-2.5 font-display font-semibold text-sm mb-1">
                <Video className="w-4 h-4 text-[#7c3aed] dark:text-[#c084fc]" />
                <span>HD Video & Screen Share</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc] leading-relaxed">
                Switch cameras mid-call, upgrade voice calls to video, or share your screen.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/85 dark:bg-[#100d1b]/90 backdrop-blur-md border border-violet-200/70 dark:border-violet-400/15">
              <div className="flex items-center gap-2.5 font-display font-semibold text-sm mb-1">
                <Mic className="w-4 h-4 text-[#7c3aed] dark:text-[#c084fc]" />
                <span>Live Waveform Notes</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc] leading-relaxed">
                Hold to record, slide to cancel, or tap to lock hands-free voice memos.
              </p>
            </div>
          </div>
        </div>

        {/* Right Interactive Card */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="rounded-3xl bg-white/95 dark:bg-[#100d1b]/95 backdrop-blur-xl border border-violet-200/80 dark:border-violet-400/15 p-6 sm:p-8 shadow-xl shadow-violet-950/10 dark:shadow-black/50">
            <div className="flex items-center justify-center gap-3 pb-5 mb-5 border-b border-violet-200/60 dark:border-violet-400/10">
              <BrandMark size="lg" label="Voxa" />
              <div>
                <div className="font-display text-lg font-bold tracking-tight leading-none">{groupName}</div>
                <div className="text-[11px] font-medium text-violet-600 dark:text-violet-300 mt-1">
                  Encrypted Calls &amp; Chats
                </div>
              </div>
            </div>
            {mode === 'auth' && (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold">
                    {isSignUp ? 'Create your account' : 'Welcome back'}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-[#9c92bc] mt-1">
                    {isSignUp ? 'Pick a username to join calls and chats' : 'Sign in to continue to your workspace'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-violet-50 dark:bg-[#1a152c]">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(true);
                      setAuthError('');
                    }}
                    className={`py-2 text-sm font-semibold rounded-lg transition-colors ${
                      isSignUp
                        ? 'bg-white dark:bg-[#7c3aed] text-[#141122] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-[#9c92bc] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Sign up
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(false);
                      setAuthError('');
                    }}
                    className={`py-2 text-sm font-semibold rounded-lg transition-colors ${
                      !isSignUp
                        ? 'bg-white dark:bg-[#7c3aed] text-[#141122] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-[#9c92bc] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Log in
                  </button>
                </div>

                <div className="space-y-3">
                  <label className="flex items-center gap-3 px-4 h-12 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/80 dark:border-violet-400/15 focus-within:border-[#8b5cf6]">
                    <User className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Username (3-20 chars)"
                      maxLength={20}
                      autoComplete="username"
                      required
                      className="w-full bg-transparent outline-none text-sm"
                    />
                  </label>
                  <label className="flex items-center gap-3 px-4 h-12 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/80 dark:border-violet-400/15 focus-within:border-[#8b5cf6]">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (6+ chars)"
                      autoComplete={isSignUp ? 'new-password' : 'current-password'}
                      required
                      className="w-full bg-transparent outline-none text-sm"
                    />
                  </label>
                </div>

                {authError && (
                  <p className="text-xs font-medium text-rose-500 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{authError}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-12 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white font-semibold text-sm shadow-lg shadow-violet-600/25 transition-all disabled:opacity-50"
                >
                  {authBusy ? 'Please wait...' : isSignUp ? 'Create account' : 'Log in'}
                </button>
              </form>
            )}

            {mode === 'profile' && (
              <form onSubmit={handleProfileSubmit} className="space-y-5">
                <div>
                  <h2 className="font-display text-xl font-bold">
                    {isEditingProfile ? 'Edit profile' : 'Set up your profile'}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-[#9c92bc] mt-1">
                    Choose a photo and the display name contacts will see.
                  </p>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <label className="relative w-28 h-28 rounded-full bg-violet-50 dark:bg-[#181329] border-2 border-dashed border-violet-300 dark:border-violet-400/30 flex items-center justify-center cursor-pointer overflow-hidden hover:border-[#8b5cf6] transition-colors">
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Profile avatar" className="w-full h-full object-cover" />
                    ) : (
                      <span className="font-display text-3xl font-bold text-slate-400">
                        {(displayName.trim()[0] || me?.username?.[0] || '?').toUpperCase()}
                      </span>
                    )}
                    <span className="absolute bottom-1 right-1 w-8 h-8 rounded-full bg-[#7c3aed] text-white flex items-center justify-center shadow-sm">
                      <Camera className="w-4 h-4" />
                    </span>
                    <input type="file" accept="image/*" onChange={handleAvatarPick} className="hidden" />
                  </label>
                  <span className="text-xs text-slate-500 dark:text-[#9c92bc]">
                    {avatarPreview ? 'Tap photo to change' : 'Tap to add a photo'}
                  </span>
                </div>

                <label className="flex items-center gap-3 px-4 h-12 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/80 dark:border-violet-400/15 focus-within:border-[#8b5cf6]">
                  <User className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Display name"
                    maxLength={20}
                    required
                    className="w-full bg-transparent outline-none text-sm"
                  />
                  <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">
                    {displayName.length}/20
                  </span>
                </label>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500 dark:text-[#9c92bc]">Device Permissions</div>
                  {(
                    [
                      { k: 'storage', label: 'Device Message Storage', desc: 'Keep messages saved on this device', Icon: HardDrive },
                      { k: 'mic', label: 'Microphone', desc: 'Voice messages & calls', Icon: Mic },
                      { k: 'cam', label: 'Camera', desc: 'Video calls', Icon: Video },
                      { k: 'ntf', label: 'Notifications', desc: 'Incoming calls & messages', Icon: Bell },
                    ] as const
                  ).map(({ k, label, desc, Icon }) => {
                    const st = perms[k];
                    const statusLabel =
                      st === 'granted'
                        ? 'Allowed'
                        : st === 'denied'
                        ? 'Blocked in browser settings'
                        : st === 'nodev'
                        ? 'No device found'
                        : st === 'na'
                        ? 'Not supported'
                        : 'Tap to allow';
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => requestPerm(k)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
                      >
                        <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold">{label}</div>
                          <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                            {desc} · {statusLabel}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {st === 'granted' ? (
                            <CheckCircle2 className="w-5 h-5 text-[#8b5cf6]" />
                          ) : st === 'denied' ? (
                            <AlertCircle className="w-5 h-5 text-rose-500" />
                          ) : st === 'na' ? (
                            <Minus className="w-5 h-5 text-slate-400" />
                          ) : (
                            <Clock className="w-5 h-5 text-amber-500" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {profileError && <p className="text-xs font-medium text-rose-500">{profileError}</p>}

                <div className="flex gap-3">
                  {isEditingProfile && onProfileCancel && (
                    <button
                      type="button"
                      onClick={onProfileCancel}
                      className="flex-1 h-12 rounded-xl bg-violet-50 dark:bg-[#181329] font-semibold text-sm"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="flex-1 h-12 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white font-semibold text-sm shadow-lg shadow-violet-600/25 transition-all disabled:opacity-50"
                  >
                    {profileBusy ? 'Saving...' : isEditingProfile ? 'Save changes' : 'Continue to Voxa'}
                  </button>
                </div>
              </form>
            )}

            {mode === 'gate' && (
              <form onSubmit={handleGateSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold">Group Passcode Required</h2>
                  <p className="text-sm text-slate-500 dark:text-[#9c92bc] mt-1">
                    Enter the shared passcode to unlock {groupName}.
                  </p>
                </div>

                <label className="flex items-center gap-3 px-4 h-12 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/80 dark:border-violet-400/15 focus-within:border-[#8b5cf6]">
                  <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="password"
                    value={gatePassword}
                    onChange={(e) => setGatePassword(e.target.value)}
                    placeholder="Group passcode"
                    autoComplete="off"
                    required
                    className="w-full bg-transparent outline-none text-sm"
                  />
                </label>

                {gateError && <p className="text-xs font-medium text-rose-500">{gateError}</p>}

                <button
                  type="submit"
                  disabled={gateBusy}
                  className="w-full h-12 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white font-semibold text-sm shadow-lg shadow-violet-600/25 transition-all disabled:opacity-50"
                >
                  {gateBusy ? 'Verifying...' : 'Unlock workspace'}
                </button>
              </form>
            )}

            {mode === 'banned' && (
              <div className="text-center space-y-4 py-4">
                <div className="w-16 h-16 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <h2 className="font-display text-xl font-bold">Account Suspended</h2>
                <p className="text-sm text-slate-500 dark:text-[#9c92bc]">
                  This account has been banned by an administrator and cannot access messages or calls.
                </p>
                <button
                  type="button"
                  onClick={onResetToAuth}
                  className="w-full h-11 rounded-xl bg-violet-50 dark:bg-[#181329] font-semibold text-sm"
                >
                  Back to Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
