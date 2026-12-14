import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  HardDrive,
  LogOut,
  Mic,
  Minus,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  User,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  DeviceStorageStatus,
  formatBytesCompact,
  getDeviceStorageStatus,
  isDeviceBackupEnabled,
  requestDevicePersistence,
} from '../utils/deviceStore';
import {
  BrowserNotifState,
  getNotificationState,
  isInAppAlertsEnabled,
  playAlertChime,
  requestAndTestNotifications,
  setInAppAlertsEnabled,
} from '../utils/notifications';

type PermStatus = 'granted' | 'denied' | 'prompt' | 'na' | 'nodev';

interface PermissionPopupModalProps {
  open: boolean;
  uid: number | null;
  mode?: 'popup' | 'settings';
  darkMode?: boolean;
  onToggleTheme?: () => void;
  onEditProfile?: () => void;
  onLogout?: () => void;
  onClose: () => void;
  onStorageEnabled?: (persisted: boolean) => void;
  onToast?: (msg: string) => void;
}

export function PermissionPopupModal({
  open,
  uid,
  mode = 'popup',
  darkMode = true,
  onToggleTheme,
  onEditProfile,
  onLogout,
  onClose,
  onStorageEnabled,
  onToast,
}: PermissionPopupModalProps) {
  const [perms, setPerms] = useState<{ mic: PermStatus; cam: PermStatus; ntf: BrowserNotifState }>({
    mic: 'prompt',
    cam: 'prompt',
    ntf: 'prompt',
  });
  const [storageStatus, setStorageStatus] = useState<DeviceStorageStatus>({
    supported: true,
    persisted: false,
    usageBytes: 0,
    quotaBytes: 0,
  });
  const [backupActive, setBackupActive] = useState(true);
  const [inAppAlerts, setInAppAlerts] = useState(true);
  const [notifFeedback, setNotifFeedback] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  async function checkMediaPerm(k: 'mic' | 'cam'): Promise<PermStatus> {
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

  async function refreshAll() {
    const [mic, cam, st] = await Promise.all([
      checkMediaPerm('mic'),
      checkMediaPerm('cam'),
      getDeviceStorageStatus(),
    ]);
    setPerms({ mic, cam, ntf: getNotificationState() });
    setStorageStatus(st);
    setBackupActive(uid ? isDeviceBackupEnabled(uid) : true);
    setInAppAlerts(isInAppAlertsEnabled(uid));
  }

  useEffect(() => {
    if (!open) return;
    setNotifFeedback('');
    refreshAll();
    const iv = setInterval(refreshAll, 2500);
    return () => clearInterval(iv);
  }, [open, uid]);

  if (!open) return null;

  async function handleEnableDeviceStorage() {
    setBusyKey('storage');
    try {
      const ok = await requestDevicePersistence(uid || undefined);
      setBackupActive(true);
      await refreshAll();
      onStorageEnabled?.(ok);
      onToast?.('Device message backup enabled');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleNotifClick() {
    setBusyKey('ntf');
    try {
      const res = await requestAndTestNotifications(uid);
      setPerms((prev) => ({ ...prev, ntf: res.state }));
      setInAppAlerts(isInAppAlertsEnabled(uid));
      setNotifFeedback(res.message);
      onToast?.(res.message);
    } finally {
      setBusyKey(null);
    }
  }

  function handleToggleInAppAlerts() {
    const next = !inAppAlerts;
    setInAppAlertsEnabled(next, uid);
    setInAppAlerts(next);
    if (next) playAlertChime();
    onToast?.(next ? 'In-app sound & banner alerts enabled' : 'In-app sound alerts muted');
  }

  async function requestMedia(k: 'mic' | 'cam') {
    setBusyKey(k);
    try {
      const s = await navigator.mediaDevices.getUserMedia(
        k === 'mic' ? { audio: true } : { video: true }
      );
      s.getTracks().forEach((t) => t.stop());
      await refreshAll();
      onToast?.(`${k === 'mic' ? 'Microphone' : 'Camera'} permission granted`);
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        setPerms((prev) => ({ ...prev, [k]: 'nodev' }));
        onToast?.(`No ${k === 'mic' ? 'microphone' : 'camera'} detected`);
      } else if (err?.name === 'NotAllowedError') {
        setPerms((prev) => ({ ...prev, [k]: 'denied' }));
        onToast?.('Blocked in browser settings');
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAllowAndContinue() {
    setBusyKey('all');
    try {
      const ok = await requestDevicePersistence(uid || undefined);
      setBackupActive(true);
      onStorageEnabled?.(ok);
      onToast?.('Messages will stay saved safely on your device');
      onClose();
    } finally {
      setBusyKey(null);
    }
  }

  const isSettings = mode === 'settings';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voxa-perm-popup-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] rounded-3xl bg-white dark:bg-[#100d1b] border border-violet-200 dark:border-violet-400/20 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-violet-200/70 dark:border-violet-400/10 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7c3aed] to-[#9333ea] text-white flex items-center justify-center shadow-md shadow-violet-600/25 shrink-0">
              {isSettings ? <Settings className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>
            <div>
              <h2 id="voxa-perm-popup-title" className="font-display text-lg font-bold leading-tight">
                {isSettings ? 'Settings' : 'Device Backup & Permissions'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc] mt-0.5">
                {isSettings
                  ? 'Manage notifications, device storage, and preferences'
                  : 'Keep your messages permanently on this device'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-violet-50 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3">
          {isSettings && (onEditProfile || onToggleTheme) && (
            <div className="grid grid-cols-2 gap-2.5 pb-1">
              {onEditProfile && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditProfile();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-2xl bg-[#f7f6fb] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">Edit Profile</div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9c92bc] truncate">Name &amp; photo</div>
                  </div>
                </button>
              )}
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="flex items-center gap-2.5 p-3 rounded-2xl bg-[#f7f6fb] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
                    {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">Appearance</div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9c92bc] truncate">
                      {darkMode ? 'Dark theme' : 'Light theme'}
                    </div>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* Device Message Storage Permission Row */}
          <button
            type="button"
            onClick={handleEnableDeviceStorage}
            disabled={busyKey === 'storage'}
            className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-violet-50/90 dark:bg-[#19132d] border border-[#8b5cf6]/45 hover:border-[#8b5cf6] text-left transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">Device Message Storage</span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]">
                  On Device
                </span>
              </div>
              <div className="text-xs text-slate-600 dark:text-[#b4acd2] mt-0.5">
                {storageStatus.persisted
                  ? `Protected on device · ${formatBytesCompact(storageStatus.usageBytes)} saved`
                  : backupActive
                  ? 'Active on this device · Tap to lock persistent storage'
                  : 'Tap to save chat history on your device'}
              </div>
            </div>
            <div className="shrink-0">
              {storageStatus.persisted || backupActive ? (
                <CheckCircle2 className="w-5 h-5 text-[#8b5cf6]" />
              ) : (
                <Clock className="w-5 h-5 text-amber-500" />
              )}
            </div>
          </button>

          {/* Notifications Permission Button (fixed + test chime) */}
          <button
            type="button"
            onClick={handleNotifClick}
            disabled={busyKey === 'ntf'}
            className="w-full flex items-center gap-3 p-3 rounded-2xl bg-[#f7f6fb] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold">Notifications</div>
              <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                {perms.ntf === 'granted'
                  ? 'Allowed · Tap to send test alert'
                  : perms.ntf === 'denied'
                  ? 'Blocked in browser · Tap for details'
                  : perms.ntf === 'na'
                  ? 'In-app alerts active'
                  : 'Tap to allow & test alerts'}
              </div>
            </div>
            <div className="shrink-0">
              {perms.ntf === 'granted' ? (
                <CheckCircle2 className="w-5 h-5 text-[#8b5cf6]" />
              ) : perms.ntf === 'denied' ? (
                <AlertCircle className="w-5 h-5 text-rose-500" />
              ) : perms.ntf === 'na' ? (
                <Minus className="w-5 h-5 text-slate-400" />
              ) : (
                <Clock className="w-5 h-5 text-amber-500" />
              )}
            </div>
          </button>

          {notifFeedback && (
            <div className="px-3 py-2 rounded-xl bg-violet-50 dark:bg-[#1a1430] text-xs text-violet-900 dark:text-violet-200 border border-violet-200/70 dark:border-violet-400/20">
              {notifFeedback}
            </div>
          )}

          {/* In-App Sound & Banner Alerts Toggle */}
          <button
            type="button"
            onClick={handleToggleInAppAlerts}
            className="w-full flex items-center gap-3 p-3 rounded-2xl bg-[#f7f6fb] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
              <Volume2 className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold">In-App Call &amp; Message Alerts</div>
              <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                {inAppAlerts ? 'Sound chime & banner enabled' : 'Muted'}
              </div>
            </div>
            <div
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                inAppAlerts ? 'bg-[#7c3aed]' : 'bg-slate-300 dark:bg-white/15'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  inAppAlerts ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </div>
          </button>

          {/* Media Permissions */}
          {(
            [
              { k: 'mic', label: 'Microphone', desc: 'Voice messages & calls', Icon: Mic },
              { k: 'cam', label: 'Camera', desc: 'Video calls', Icon: Video },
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
                onClick={() => requestMedia(k)}
                disabled={busyKey === k}
                className="w-full flex items-center gap-3 p-3 rounded-2xl bg-[#f7f6fb] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 hover:border-[#8b5cf6]/70 text-left transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#100d1b] flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] shrink-0">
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

          <p className="text-[11px] text-slate-500 dark:text-[#9c92bc] leading-relaxed pt-1">
            Messages and chat history are saved locally inside your browser&apos;s IndexedDB storage on this device so conversations stay available even if the server restarts.
          </p>
        </div>

        <div className="px-6 pb-5 pt-3 border-t border-violet-200/60 dark:border-violet-400/10 flex items-center gap-3 shrink-0">
          {isSettings && onLogout ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="px-4 h-11 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-sm font-semibold flex items-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Log out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-11 rounded-xl bg-violet-50 dark:bg-[#181329] text-sm font-semibold text-slate-700 dark:text-[#b4acd2] hover:bg-violet-100 dark:hover:bg-white/10 transition-colors"
            >
              Not now
            </button>
          )}
          <button
            type="button"
            onClick={handleAllowAndContinue}
            disabled={busyKey === 'all'}
            className="flex-1 h-11 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white text-sm font-semibold shadow-lg shadow-violet-600/25 transition-all disabled:opacity-50"
          >
            {busyKey === 'all' ? 'Saving...' : isSettings ? 'Done' : 'Allow Device Backup'}
          </button>
        </div>
      </div>
    </div>
  );
}
