import { ChatMessage, ReactionTuple, RoomSummary } from '../types';

const DB_NAME = 'voxa_device_vault';
const DB_VERSION = 1;
const STORE_NAME = 'user_state';

export interface DeviceVaultData {
  uid: number;
  messagesByRoom: Record<string, ChatMessage[]>;
  rooms: RoomSummary[];
  unreadByRoom: Record<string, number>;
  pinnedRooms: string[];
  updatedAt: number;
}

export interface DeviceStorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'uid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadDeviceVault(uid: number): Promise<DeviceVaultData | null> {
  const db = await openVaultDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(uid);
      req.onsuccess = () => {
        resolve((req.result as DeviceVaultData | undefined) || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDeviceVault(data: DeviceVaultData): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        uid: data.uid,
        messagesByRoom: data.messagesByRoom,
        rooms: data.rooms,
        unreadByRoom: data.unreadByRoom,
        pinnedRooms: data.pinnedRooms,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function isDeviceBackupEnabled(uid: number): boolean {
  try {
    return localStorage.getItem(`voxa_device_backup_${uid}`) !== 'off';
  } catch {
    return true;
  }
}

export function setDeviceBackupEnabled(uid: number, enabled: boolean): void {
  try {
    localStorage.setItem(`voxa_device_backup_${uid}`, enabled ? 'on' : 'off');
  } catch {
    // ignore storage quota errors
  }
}

export function hasSeenPermissionPrompt(uid: number): boolean {
  try {
    return localStorage.getItem(`voxa_perm_prompt_seen_${uid}`) === '1';
  } catch {
    return false;
  }
}

export function markPermissionPromptSeen(uid: number): void {
  try {
    localStorage.setItem(`voxa_perm_prompt_seen_${uid}`, '1');
  } catch {
    // ignore
  }
}

export async function requestDevicePersistence(uid?: number): Promise<boolean> {
  if (uid) {
    setDeviceBackupEnabled(uid, true);
  }
  try {
    if (navigator.storage?.persist) {
      const persisted = await navigator.storage.persist();
      return persisted || 'indexedDB' in window;
    }
    return 'indexedDB' in window;
  } catch {
    return 'indexedDB' in window;
  }
}

export async function getDeviceStorageStatus(): Promise<DeviceStorageStatus> {
  const supported = typeof window !== 'undefined' && 'indexedDB' in window;
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage || 0;
      quotaBytes = est.quota || 0;
    }
  } catch {
    // ignore
  }
  return { supported, persisted, usageBytes, quotaBytes };
}

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function mergeMessagesSafely(
  localMsgs: ChatMessage[],
  serverMsgs: ChatMessage[],
  deletions: string[],
  rxMap: Record<string, ReactionTuple[]>
): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  localMsgs.forEach((m) => {
    map.set(m.mid, m);
  });
  serverMsgs.forEach((m) => {
    map.set(m.mid, { ...m, pd: false });
  });
  deletions.forEach((mid) => {
    map.delete(mid);
  });
  const merged = Array.from(map.values()).map((m) => ({
    ...m,
    rx: rxMap[m.mid] || m.rx || [],
  }));
  merged.sort((a, b) => {
    const seqDiff = (a.seq || 0) - (b.seq || 0);
    if (seqDiff !== 0) return seqDiff;
    return (a.ts || 0) - (b.ts || 0);
  });
  return merged;
}
