export type BrowserNotifState = 'granted' | 'denied' | 'prompt' | 'na';

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getNotificationState(): BrowserNotifState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'na';
  try {
    const p = Notification.permission;
    if (p === 'granted') return 'granted';
    if (p === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'na';
  }
}

export function isInAppAlertsEnabled(uid?: number | null): boolean {
  try {
    const key = uid ? `voxa_inapp_alerts_${uid}` : 'voxa_inapp_alerts_default';
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}

export function setInAppAlertsEnabled(enabled: boolean, uid?: number | null): void {
  try {
    const key = uid ? `voxa_inapp_alerts_${uid}` : 'voxa_inapp_alerts_default';
    localStorage.setItem(key, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
}

export function playAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 350);
  } catch {
    // ignore autoplay restriction
  }
}

export async function requestAndTestNotifications(uid?: number | null): Promise<{
  state: BrowserNotifState;
  message: string;
  ok: boolean;
}> {
  setInAppAlertsEnabled(true, uid);

  if (typeof window === 'undefined' || !('Notification' in window)) {
    playAlertChime();
    return {
      state: 'na',
      ok: true,
      message: 'In-app sound & banner alerts enabled (browser push not supported here).',
    };
  }

  let current = getNotificationState();
  if (current === 'granted') {
    try {
      new Notification('Voxa Notifications Active', {
        body: 'You will receive alerts for incoming calls and messages.',
        icon: '/assets/aistudio/Voxa_Neon_Calling_App_Logo_77a899fe.png',
      });
    } catch {
      // ignore if constructor blocked
    }
    playAlertChime();
    return { state: 'granted', ok: true, message: 'Notifications are active!' };
  }

  if (current === 'denied') {
    playAlertChime();
    return {
      state: 'denied',
      ok: false,
      message: isEmbeddedIframe()
        ? 'Browser blocked notifications in preview frame. Open in a new tab or allow in site settings — In-app alerts are active.'
        : 'Blocked in browser site settings. Click the lock icon near the URL to allow Notifications.',
    };
  }

  // Request permission cleanly supporting Promise, legacy callback, and iframe timeout
  try {
    const result = await new Promise<NotificationPermission>((resolve) => {
      let settled = false;
      const done = (perm: NotificationPermission) => {
        if (!settled) {
          settled = true;
          resolve(perm);
        }
      };
      const timer = setTimeout(() => done(Notification.permission || 'default'), 2500);
      try {
        const ret = Notification.requestPermission((cbPerm) => {
          clearTimeout(timer);
          done(cbPerm);
        });
        if (ret && typeof ret.then === 'function') {
          ret
            .then((p) => {
              clearTimeout(timer);
              done(p);
            })
            .catch(() => {
              clearTimeout(timer);
              done(Notification.permission || 'denied');
            });
        }
      } catch {
        clearTimeout(timer);
        done(Notification.permission || 'denied');
      }
    });

    current = result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt';
    if (current === 'granted') {
      try {
        new Notification('Voxa Notifications Enabled', {
          body: 'You will now be notified for incoming calls and new messages.',
          icon: '/assets/aistudio/Voxa_Neon_Calling_App_Logo_77a899fe.png',
        });
      } catch {
        // ignore
      }
      playAlertChime();
      return { state: 'granted', ok: true, message: 'Notifications enabled!' };
    }

    playAlertChime();
    return {
      state: current,
      ok: false,
      message: isEmbeddedIframe()
        ? 'Preview frame blocked browser popup. Open app in a new tab for OS alerts — In-app sound & banner alerts are enabled.'
        : current === 'denied'
        ? 'Notifications were blocked. Enable them in your browser site settings.'
        : 'Permission dismissed — In-app alerts are active.',
    };
  } catch {
    playAlertChime();
    return {
      state: getNotificationState(),
      ok: false,
      message: 'In-app sound & banner alerts enabled.',
    };
  }
}
