import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  ArrowLeft,
  Info,
  Link2,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Phone,
  Pin,
  Search,
  Send,
  Settings,
  Smile,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
  PhoneCall,
  PhoneMissed,
  PhoneIncoming,
} from 'lucide-react';
import {
  ActiveCallState,
  CallHistoryItem,
  ChatMessage,
  DirectoryUser,
  GroupDetail,
  IceConfig,
  ReplyMeta,
  RoomSummary,
  UserMe,
} from './types';
import {
  apiRequest,
  formatClockTime,
  formatDuration,
  formatRelativeTime,
  generateClientId,
  makeDmRoomId,
  unlockAudioContext,
} from './utils/api';
import {
  hasSeenPermissionPrompt,
  isDeviceBackupEnabled,
  loadDeviceVault,
  markPermissionPromptSeen,
  mergeMessagesSafely,
  saveDeviceVault,
} from './utils/deviceStore';
import { isInAppAlertsEnabled, playAlertChime } from './utils/notifications';
import { AuthGateView, AuthScreenMode } from './components/AuthGateView';
import { Avatar } from './components/Avatar';
import { MessageBubble } from './components/MessageBubble';
import { VoiceRecorder } from './components/VoiceRecorder';
import { CallOverlay } from './components/CallOverlay';
import { AdminConsoleModal } from './components/AdminConsoleModal';
import { BrandMark } from './components/BrandMark';
import { PermissionPopupModal } from './components/PermissionPopupModal';
import { NewChatGroupModal, NewChatModalMode } from './components/NewChatGroupModal';

const COMPOSER_EMOJIS = [
  '😀', '😂', '🥹', '😍', '🥰', '😎', '🤩', '🥳', '🤔', '🙌',
  '👏', '👍', '❤️', '🔥', '✨', '🎉', '🙏', '💯', '😮', '😢',
];

export default function App() {
  // Theme state (syncs .dark on <html> and <meta name="theme-color">)
  const [darkMode, setDarkMode] = useState(true);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', darkMode ? '#07060b' : '#f6f5fa');
  }, [darkMode]);

  // Config & Auth state (session token held strictly in React memory)
  const [config, setConfig] = useState<IceConfig>({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    group: 'Voxa Lounge',
    pic: '',
  });
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<UserMe | null>(null);
  const [screenMode, setScreenMode] = useState<AuthScreenMode | 'app'>('auth');
  const [editingProfile, setEditingProfile] = useState(false);

  // Navigation & Workspace State
  const [navTab, setNavTab] = useState<'chats' | 'calls' | 'people'>('chats');
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'direct' | 'groups'>('all');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(() => window.location.pathname.startsWith('/admin'));
  const [permPopupOpen, setPermPopupOpen] = useState(false);
  const [permPopupMode, setPermPopupMode] = useState<'popup' | 'settings'>('popup');
  const [deleteChatTarget, setDeleteChatTarget] = useState<RoomSummary | null>(null);
  const [deleteChatBusy, setDeleteChatBusy] = useState(false);
  const [holdingRoomId, setHoldingRoomId] = useState<string | null>(null);
  const [newChatModal, setNewChatModal] = useState<{ open: boolean; mode: NewChatModalMode }>({
    open: false,
    mode: 'chat',
  });

  // Rooms, Directory, Call Logs
  const [activeRoom, setActiveRoom] = useState<string>('main');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<number>>(new Set());
  const [activeGroupDetail, setActiveGroupDetail] = useState<GroupDetail | null>(null);

  // Messages per room + Device Vault metadata
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessage[]>>({});
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
  const [pinnedRooms, setPinnedRooms] = useState<string[]>(['main']);
  const [systemBanner, setSystemBanner] = useState<string | null>(null);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, string>>({});
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  // Composer State
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyMeta | null>(null);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Socket & WebRTC Call State
  const [socket, setSocket] = useState<Socket | null>(null);
  const [mySid, setMySid] = useState<string>('');
  const [callState, setCallState] = useState<ActiveCallState | null>(null);
  const [inCall, setInCall] = useState(false);
  const [dismissedCall, setDismissedCall] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;
  const mobileShowChatRef = useRef(mobileShowChat);
  mobileShowChatRef.current = mobileShowChat;
  const vaultHydratedUidRef = useRef<number | null>(null);
  const lastSeqRef = useRef<Record<string, number>>({});
  const lastDvRef = useRef<Record<string, number>>({});
  const msgsEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // Load initial server config (group name, pic, ICE/TURN servers)
  useEffect(() => {
    apiRequest<IceConfig>('/api/config', { method: 'GET' })
      .then(setConfig)
      .catch(() => {});
  }, []);

  // Hydrate messages, rooms, unread counts, and pins from device IndexedDB vault on login
  useEffect(() => {
    if (screenMode !== 'app' || !me) return;
    let cancelled = false;
    (async () => {
      if (vaultHydratedUidRef.current !== me.id) {
        const vault = await loadDeviceVault(me.id);
        if (cancelled) return;
        if (vault) {
          if (vault.messagesByRoom && Object.keys(vault.messagesByRoom).length > 0) {
            setMessagesByRoom((prev) => {
              const mergedRooms: Record<string, ChatMessage[]> = { ...vault.messagesByRoom };
              Object.entries(prev).forEach(([rid, msgs]) => {
                mergedRooms[rid] = mergeMessagesSafely(mergedRooms[rid] || [], msgs, [], {});
              });
              return mergedRooms;
            });
          }
          if (vault.rooms?.length) {
            setRooms((prev) => (prev.length > 0 ? prev : vault.rooms));
          }
          if (vault.unreadByRoom) {
            setUnreadByRoom(vault.unreadByRoom);
          }
          if (vault.pinnedRooms?.length) {
            setPinnedRooms(vault.pinnedRooms);
          }
        }
        vaultHydratedUidRef.current = me.id;
      }

      if (!hasSeenPermissionPrompt(me.id)) {
        setPermPopupMode('popup');
        setPermPopupOpen(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [screenMode, me]);

  // Persist messages, rooms, unread counts, and pins locally to user's device IndexedDB
  useEffect(() => {
    if (screenMode !== 'app' || !me || vaultHydratedUidRef.current !== me.id) return;
    if (!isDeviceBackupEnabled(me.id)) return;
    const timer = setTimeout(() => {
      saveDeviceVault({
        uid: me.id,
        messagesByRoom,
        rooms,
        unreadByRoom,
        pinnedRooms,
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [screenMode, me, messagesByRoom, rooms, unreadByRoom, pinnedRooms]);

  // Fetch custom group details when viewing a custom group in info drawer
  const refreshGroupDetail = useCallback(
    async (gid: string) => {
      if (!token || !gid.startsWith('grp:')) {
        setActiveGroupDetail(null);
        return;
      }
      try {
        const res = await apiRequest<GroupDetail>(`/api/groups/${encodeURIComponent(gid)}`, {
          method: 'GET',
          token,
        });
        setActiveGroupDetail(res);
      } catch {
        setActiveGroupDetail(null);
      }
    },
    [token]
  );

  useEffect(() => {
    if (infoDrawerOpen && activeRoom.startsWith('grp:')) {
      refreshGroupDetail(activeRoom);
    } else if (!activeRoom.startsWith('grp:')) {
      setActiveGroupDetail(null);
    }
  }, [infoDrawerOpen, activeRoom, refreshGroupDetail]);

  // Fetch rooms, directory, and call logs
  const refreshSidebarData = useCallback(async () => {
    if (!token || screenMode !== 'app') return;
    try {
      const [rRes, dRes, cRes] = await Promise.all([
        apiRequest<{ rooms: RoomSummary[] }>('/api/rooms', { method: 'GET', token }),
        apiRequest<{ users: DirectoryUser[] }>('/api/directory', { method: 'GET', token }),
        apiRequest<{ calls: CallHistoryItem[] }>('/api/calls', { method: 'GET', token }),
      ]);
      const dirIds = new Set(dRes.users.map((u) => u.id));
      setRooms((prev) => {
        const serverMap = new Map(rRes.rooms.map((r) => [r.id, r]));
        const extras = prev.filter(
          (r) => !serverMap.has(r.id) && r.id.startsWith('dm:') && r.peerId && dirIds.has(r.peerId)
        );
        return [...rRes.rooms, ...extras];
      });
      setDirectory(dRes.users);
      setCallHistory(cRes.calls);
      const onSet = new Set<number>();
      dRes.users.forEach((u) => {
        if (u.online) onSet.add(u.id);
      });
      setOnlineIds(onSet);
    } catch {
      // ignore transient error
    }
  }, [token, screenMode]);

  // Enter workspace after auth/profile
  const attemptEnterWorkspace = useCallback(
    async (tok: string) => {
      try {
        const g = await apiRequest<{ ok?: boolean; need?: boolean }>('/api/gate', { token: tok });
        if (g.need) {
          setScreenMode('gate');
        } else {
          setScreenMode('app');
        }
      } catch (err: any) {
        if (err.status === 401) {
          setToken(null);
          setMe(null);
          setScreenMode('auth');
        } else {
          showToast('Connection error, please try again');
        }
      }
    },
    [showToast]
  );

  // Socket.IO connection lifecycle when in 'app' mode
  useEffect(() => {
    if (screenMode !== 'app' || !token || !me) return;

    const s = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });
    setSocket(s);

    const joinRoom = (room: string) => {
      s.emit('join', {
        token,
        room,
        last: lastSeqRef.current[room] || 0,
        dv: lastDvRef.current[room] || 0,
      });
    };

    s.on('connect', () => {
      joinRoom(activeRoomRef.current);
      refreshSidebarData();
    });

    s.on('auth_error', () => {
      setToken(null);
      setMe(null);
      setScreenMode('auth');
    });

    s.on('need_pass', () => {
      setScreenMode('gate');
    });

    s.on('banned', () => {
      setToken(null);
      setMe(null);
      setInCall(false);
      setCallState(null);
      setScreenMode('banned');
    });

    s.on('joined', (d: {
      id: string;
      room: string;
      msgs: ChatMessage[];
      call: ActiveCallState | null;
      rx: Record<string, any>;
      dels: string[];
      dv: number;
    }) => {
      setMySid(d.id);
      if (d.dv) lastDvRef.current[d.room] = d.dv;

      setMessagesByRoom((prev) => {
        const existing = prev[d.room] || [];
        d.msgs.forEach((m) => {
          if (m.seq > (lastSeqRef.current[d.room] || 0)) {
            lastSeqRef.current[d.room] = m.seq;
          }
        });
        const merged = mergeMessagesSafely(existing, d.msgs, d.dels, d.rx || {});
        return { ...prev, [d.room]: merged };
      });

      if (d.call) {
        setCallState(d.call);
      }
      refreshSidebarData();
    });

    s.on('msg', (m: ChatMessage) => {
      const r = m.room || 'main';
      if (m.seq && m.seq > (lastSeqRef.current[r] || 0)) {
        lastSeqRef.current[r] = m.seq;
      }
      setMessagesByRoom((prev) => {
        const list = prev[r] || [];
        const idx = list.findIndex((x) => x.mid === m.mid);
        if (idx >= 0) {
          const copy = [...list];
          copy[idx] = { ...m, pd: false };
          return { ...prev, [r]: copy };
        }
        return { ...prev, [r]: [...list, m] };
      });
      const isViewingRoom =
        r === activeRoomRef.current &&
        (window.innerWidth >= 768 || mobileShowChatRef.current);
      if (m.cid !== String(me.id) && !isViewingRoom) {
        setUnreadByRoom((prev) => ({
          ...prev,
          [r]: (prev[r] || 0) + 1,
        }));
        if (isInAppAlertsEnabled(me.id)) {
          playAlertChime();
        }
      }
      if (document.hidden && m.cid !== String(me.id)) {
        if (isInAppAlertsEnabled(me.id)) {
          playAlertChime();
        }
        try {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(m.name, {
              body: m.au ? 'Voice message' : m.text,
              icon: '/assets/aistudio/Voxa_Neon_Calling_App_Logo_77a899fe.png',
            });
          }
        } catch {}
      }
      refreshSidebarData();
    });

    s.on('group_created', (d: { id: string; name: string }) => {
      refreshSidebarData();
      if (d?.name) {
        showToast(`Added to group "${d.name}"`);
      }
    });

    s.on('preview', (d: { room?: string; mid: string; pv: any }) => {
      const r = d.room || 'main';
      setMessagesByRoom((prev) => {
        const list = prev[r];
        if (!list) return prev;
        return {
          ...prev,
          [r]: list.map((m) => (m.mid === d.mid ? { ...m, pv: d.pv } : m)),
        };
      });
    });

    s.on('del', (d: { room?: string; mid: string }) => {
      const r = d.room || 'main';
      setMessagesByRoom((prev) => {
        const list = prev[r];
        if (!list) return prev;
        return {
          ...prev,
          [r]: list.filter((m) => m.mid !== d.mid),
        };
      });
      refreshSidebarData();
    });

    s.on('rx', (d: { room?: string; mid: string; rx: any[] }) => {
      const r = d.room || 'main';
      setMessagesByRoom((prev) => {
        const list = prev[r];
        if (!list) return prev;
        return {
          ...prev,
          [r]: list.map((m) => (m.mid === d.mid ? { ...m, rx: d.rx } : m)),
        };
      });
    });

    s.on('typing', (d: { room: string; cid: string; name: string; typing: boolean }) => {
      setTypingByRoom((prev) => {
        const copy = { ...prev };
        if (d.typing) {
          copy[d.room] = d.name;
        } else {
          delete copy[d.room];
        }
        return copy;
      });
    });

    s.on('system', (d: { room: string; text: string }) => {
      if (d.room === activeRoomRef.current) {
        setSystemBanner(d.text);
        setTimeout(() => setSystemBanner(null), 3200);
      }
    });

    s.on('presence', (d: { onlineIds: number[] }) => {
      setOnlineIds(new Set(d.onlineIds));
      refreshSidebarData();
    });

    s.on('call_state', (st: ActiveCallState | null) => {
      setCallState((prev) => {
        if (!st) {
          setDismissedCall(false);
          return null;
        }
        return st;
      });
      refreshSidebarData();
    });

    s.on('call_incoming', (d: { room: string; roomName: string; from: string; video: boolean }) => {
      if (document.hidden) {
        try {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(d.from, {
              body: d.video ? 'Incoming video call' : 'Incoming voice call',
            });
          }
        } catch {}
      }
    });

    s.on('call_ended', (d: { room: string; reason: string }) => {
      setInCall(false);
      setDismissedCall(false);
      setLocalStream((prev) => {
        prev?.getTracks().forEach((t) => t.stop());
        return null;
      });
      showToast(
        d.reason === 'no_answer'
          ? 'No answer'
          : d.reason === 'declined'
          ? 'Call declined'
          : 'Call ended'
      );
      refreshSidebarData();
    });

    const syncInterval = setInterval(() => {
      if (s.connected) {
        const r = activeRoomRef.current;
        s.emit('sync', { room: r, last: lastSeqRef.current[r] || 0, dv: lastDvRef.current[r] || 0 }, (res: any) => {
          if (!res) return;
          if (res.rejoin) {
            joinRoom(r);
            return;
          }
          if (res.msgs?.length || res.dels?.length) {
            setMessagesByRoom((prev) => {
              const map = new Map<string, ChatMessage>();
              (prev[r] || []).forEach((m) => map.set(m.mid, m));
              (res.msgs || []).forEach((m: ChatMessage) => {
                map.set(m.mid, m);
                if (m.seq > (lastSeqRef.current[r] || 0)) lastSeqRef.current[r] = m.seq;
              });
              (res.dels || []).forEach((mid: string) => map.delete(mid));
              const merged = Array.from(map.values()).map((m) => ({
                ...m,
                rx: res.rx?.[m.mid] || m.rx || [],
              }));
              merged.sort((a, b) => a.seq - b.seq);
              return { ...prev, [r]: merged };
            });
          }
          if (res.dv) lastDvRef.current[r] = res.dv;
          if (res.call !== undefined) setCallState(res.call);
        });
      }
    }, 12000);

    return () => {
      clearInterval(syncInterval);
      s.disconnect();
      setSocket(null);
    };
  }, [screenMode, token, me, refreshSidebarData, showToast]);

  // Switch active room & join via socket
  const selectRoom = useCallback(
    (roomId: string) => {
      setActiveRoom(roomId);
      setMobileShowChat(true);
      setReplyTo(null);
      setChatSearchOpen(false);
      setChatSearchQuery('');
      setUnreadByRoom((prev) => {
        if (!prev[roomId]) return prev;
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      // Ensure a newly started 1-on-1 DM appears immediately in Chats list
      if (roomId.startsWith('dm:') && me) {
        const peer = directory.find((u) => makeDmRoomId(me.id, u.id) === roomId);
        if (peer) {
          setRooms((prev) => {
            if (prev.some((r) => r.id === roomId)) return prev;
            return [
              ...prev,
              {
                id: roomId,
                type: 'dm',
                name: peer.name,
                peerId: peer.id,
                peerUsername: peer.username,
                peerOnline: onlineIds.has(peer.id),
              },
            ];
          });
        }
      }
      if (socket && token) {
        socket.emit('join', {
          token,
          room: roomId,
          last: lastSeqRef.current[roomId] || 0,
          dv: lastDvRef.current[roomId] || 0,
        });
      }
    },
    [socket, token, me, directory, onlineIds]
  );

  function togglePinRoom(roomId: string, e: React.MouseEvent) {
    e.stopPropagation();
    setPinnedRooms((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  }

  const cancelHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartPosRef.current = null;
    setHoldingRoomId(null);
  }, []);

  const startHoldTimer = useCallback(
    (room: RoomSummary, clientX: number, clientY: number) => {
      cancelHoldTimer();
      longPressTriggeredRef.current = false;
      holdStartPosRef.current = { x: clientX, y: clientY };
      setHoldingRoomId(room.id);
      holdTimerRef.current = setTimeout(() => {
        longPressTriggeredRef.current = true;
        setHoldingRoomId(null);
        holdStartPosRef.current = null;
        try {
          navigator.vibrate?.(35);
        } catch {
          // ignore
        }
        setDeleteChatTarget(room);
      }, 2000);
    },
    [cancelHoldTimer]
  );

  async function handleConfirmDeleteChat() {
    if (!deleteChatTarget || !token || !me) return;
    const target = deleteChatTarget;
    setDeleteChatBusy(true);
    try {
      await apiRequest(`/api/rooms/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
        token,
      });

      const nextMessages = { ...messagesByRoom };
      delete nextMessages[target.id];

      const nextUnread = { ...unreadByRoom };
      delete nextUnread[target.id];

      const nextRooms =
        target.id === 'main'
          ? rooms.map((r) => (r.id === 'main' ? { ...r, lastMsg: undefined } : r))
          : rooms.filter((r) => r.id !== target.id);

      const nextPins =
        target.id === 'main' ? pinnedRooms : pinnedRooms.filter((id) => id !== target.id);

      delete lastSeqRef.current[target.id];
      delete lastDvRef.current[target.id];

      setMessagesByRoom(nextMessages);
      setUnreadByRoom(nextUnread);
      setRooms(nextRooms);
      setPinnedRooms(nextPins);

      if (isDeviceBackupEnabled(me.id)) {
        await saveDeviceVault({
          uid: me.id,
          messagesByRoom: nextMessages,
          rooms: nextRooms,
          unreadByRoom: nextUnread,
          pinnedRooms: nextPins,
          updatedAt: Date.now(),
        }).catch(() => {});
      }

      if (activeRoom === target.id) {
        setActiveRoom('main');
        setMobileShowChat(false);
        setInfoDrawerOpen(false);
      }
      setDeleteChatTarget(null);
      showToast(
        target.id === 'main'
          ? 'Chat history cleared'
          : target.type === 'group'
          ? `Deleted group "${target.name}"`
          : `Deleted chat with ${target.name}`
      );
    } catch (err: any) {
      showToast(err.message || 'Could not delete chat');
    } finally {
      setDeleteChatBusy(false);
    }
  }

  // Auto-scroll to latest message
  const activeMessages = messagesByRoom[activeRoom] || [];
  useEffect(() => {
    if (!chatSearchOpen) {
      msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeMessages.length, activeRoom, chatSearchOpen]);

  // Typing indicator emit
  function handleDraftChange(val: string) {
    setDraft(val);
    if (!socket) return;
    socket.emit('typing', { room: activeRoom, typing: Boolean(val.trim()) });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (val.trim()) {
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing', { room: activeRoom, typing: false });
      }, 2200);
    }
  }

  // Send text message
  function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !me || !socket) return;
    const mid = generateClientId();
    const optimistic: ChatMessage = {
      mid,
      room: activeRoom,
      cid: String(me.id),
      name: me.name,
      text,
      ts: Date.now(),
      seq: Number.MAX_SAFE_INTEGER,
      reply: replyTo || undefined,
      pd: true,
    };

    setMessagesByRoom((prev) => ({
      ...prev,
      [activeRoom]: [...(prev[activeRoom] || []), optimistic],
    }));
    setDraft('');
    setReplyTo(null);
    setEmojiMenuOpen(false);
    socket.emit('typing', { room: activeRoom, typing: false });

    socket.emit('msg', { room: activeRoom, mid, text, reply: optimistic.reply }, (res: any) => {
      if (!res?.ok) {
        showToast('Could not send message');
      }
    });
  }

  // WebRTC Call starters & handlers
  async function acquireMedia(video: boolean): Promise<MediaStream | null> {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
      return s;
    } catch {
      showToast('Allow microphone / camera access to place calls');
      return null;
    }
  }

  async function startCallInRoom(roomId: string, video: boolean) {
    if (!socket || inCall || callState) {
      if (callState) showToast('A call is already active');
      return;
    }
    unlockAudioContext();
    if (roomId !== activeRoom) {
      selectRoom(roomId);
    }
    const stream = await acquireMedia(video);
    if (!stream) return;

    socket.emit('call_start', { room: roomId, video }, (res: any) => {
      if (res?.err) {
        stream.getTracks().forEach((t) => t.stop());
        showToast(res.err === 'busy' ? 'A call is already active' : 'Could not start call');
        return;
      }
      setLocalStream(stream);
      setInCall(true);
    });
  }

  async function acceptIncomingCall() {
    if (!socket || inCall || !callState) return;
    unlockAudioContext();
    const stream = await acquireMedia(callState.video);
    if (!stream) return;
    setLocalStream(stream);
    setInCall(true);
    socket.emit('call_accept', { room: callState.room });
  }

  function declineIncomingCall() {
    if (!socket || !callState) return;
    setDismissedCall(true);
    socket.emit('call_decline', { room: callState.room });
  }

  function hangupCall() {
    if (socket) socket.emit('call_leave');
    setInCall(false);
    setLocalStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
  }

  async function handleLogout() {
    if (token) {
      await apiRequest('/api/logout', { token }).catch(() => {});
    }
    socket?.disconnect();
    setSocket(null);
    setToken(null);
    setMe(null);
    vaultHydratedUidRef.current = null;
    setMessagesByRoom({});
    setRooms([]);
    setUnreadByRoom({});
    setDirectory([]);
    setCallHistory([]);
    setInCall(false);
    setCallState(null);
    setPermPopupOpen(false);
    setScreenMode('auth');
  }

  // Render Auth / Profile / Gate / Banned screens
  if (screenMode !== 'app') {
    return (
      <>
        <AuthGateView
          mode={screenMode}
          groupName={config.group}
          groupPic={config.pic}
          token={token}
          me={me}
          isEditingProfile={editingProfile}
          onAuthSuccess={(tok, user, isNew) => {
            setToken(tok);
            setMe(user);
            setEditingProfile(false);
            if (isNew) {
              setScreenMode('profile');
            } else {
              attemptEnterWorkspace(tok);
            }
          }}
          onProfileSaved={(updated) => {
            setMe(updated);
            if (editingProfile) {
              setEditingProfile(false);
              setScreenMode('app');
            } else if (token) {
              attemptEnterWorkspace(token);
            }
          }}
          onProfileCancel={
            editingProfile
              ? () => {
                  setEditingProfile(false);
                  setScreenMode('app');
                }
              : undefined
          }
          onGateUnlocked={() => setScreenMode('app')}
          onResetToAuth={() => {
            setToken(null);
            setMe(null);
            setScreenMode('auth');
          }}
        />
        {toastMsg && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-medium shadow-lg">
            {toastMsg}
          </div>
        )}
      </>
    );
  }

  // Active Room metadata
  const currentRoomObj = rooms.find((r) => r.id === activeRoom);
  const isGroupRoom = activeRoom === 'main' || activeRoom.startsWith('grp:');
  const currentRoomName =
    activeRoom === 'main'
      ? config.group
      : currentRoomObj?.name ||
        directory.find((u) => me && makeDmRoomId(me.id, u.id) === activeRoom)?.name ||
        (activeRoom.startsWith('grp:') ? 'Group Chat' : 'Direct Chat');
  const currentPeerId = isGroupRoom
    ? undefined
    : currentRoomObj?.peerId ||
      directory.find((u) => me && makeDmRoomId(me.id, u.id) === activeRoom)?.id;
  const currentPeerOnline = currentPeerId ? onlineIds.has(currentPeerId) : false;

  const displayedMessages = chatSearchOpen && chatSearchQuery.trim()
    ? activeMessages.filter((m) =>
        m.text.toLowerCase().includes(chatSearchQuery.trim().toLowerCase())
      )
    : activeMessages;

  // Sidebar filtering & pinning (pinned chats stay on top like WhatsApp)
  const q = sidebarSearch.trim().toLowerCase();
  const totalUnreadChats = Object.values(unreadByRoom).filter((n) => n > 0).length;
  const filteredRooms = rooms
    .filter((r) => {
      const matchesSearch = !q || r.name.toLowerCase().includes(q);
      const unreadCount = unreadByRoom[r.id] || 0;
      const matchesType =
        chatFilter === 'all'
          ? true
          : chatFilter === 'unread'
          ? unreadCount > 0
          : chatFilter === 'groups'
          ? r.type === 'group'
          : r.type === 'dm';
      return matchesSearch && matchesType;
    })
    .sort((a, b) => {
      const aPin = pinnedRooms.includes(a.id) ? 1 : 0;
      const bPin = pinnedRooms.includes(b.id) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      const aTs = a.lastMsg?.ts || 0;
      const bTs = b.lastMsg?.ts || 0;
      return bTs - aTs;
    });
  const filteredDirectory = directory.filter(
    (u) => u.id !== me?.id && (!q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
  );
  const filteredCalls = callHistory.filter((c) => !q || c.roomName.toLowerCase().includes(q) || c.callerName.toLowerCase().includes(q));
  const sharedLinks = activeMessages.filter((m) => m.pv && m.pv.url);

  return (
    <div className="h-dvh w-full flex flex-col md:flex-row bg-[#f6f5fa] dark:bg-[#07060b] text-[#141122] dark:text-[#f5f3ff] overflow-hidden">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden md:flex flex-col items-center justify-between w-[68px] py-4 bg-white/95 dark:bg-[#0e0c18] border-r border-violet-200/70 dark:border-violet-400/10 shrink-0">
        <div className="flex flex-col items-center gap-3.5">
          <button
            type="button"
            onClick={() => {
              setNavTab('chats');
              selectRoom('main');
            }}
            aria-label="Voxa Home"
            title="Voxa"
            className="mb-1 transition-transform hover:scale-105"
          >
            <BrandMark size="md" />
          </button>

          <button
            type="button"
            onClick={() => setNavTab('chats')}
            aria-label="Chats"
            title="Chats"
            className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'chats'
                ? 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                : 'text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/5'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setNavTab('calls')}
            aria-label="Calls"
            title="Calls"
            className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'calls'
                ? 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                : 'text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/5'
            }`}
          >
            <Phone className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setNavTab('people')}
            aria-label="People"
            title="People"
            className={`relative w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
              navTab === 'people'
                ? 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                : 'text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/5'
            }`}
          >
            <Users className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => setDarkMode(!darkMode)}
            aria-label="Toggle color theme"
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/5 transition-colors"
          >
            {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProfile(true);
              setScreenMode('profile');
            }}
            aria-label="Edit profile"
            title="Edit profile"
            className="rounded-full hover:ring-2 hover:ring-[#a855f7] transition-all"
          >
            <Avatar uid={me?.id} name={me?.name || 'Me'} size="sm" />
          </button>
          <button
            type="button"
            onClick={() => {
              setPermPopupMode('settings');
              setPermPopupOpen(true);
            }}
            aria-label="Settings"
            title="Settings"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/5 hover:text-[#7c3aed] dark:hover:text-[#c084fc] transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Log out"
            title="Log out"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 dark:text-[#9c92bc] hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* Sidebar List (Chats / Calls / People) */}
      <section
        className={`relative ${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-[330px] lg:w-[360px] h-full bg-white dark:bg-[#0e0c18] border-r border-violet-200/70 dark:border-violet-400/10 shrink-0`}
      >
        {/* Sidebar Header */}
        <div className="px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 flex items-center justify-between border-b border-violet-200/60 dark:border-violet-400/10">
          <div className="flex items-center gap-2.5">
            <BrandMark size="sm" className="md:hidden" />
            <h1 className="font-display text-xl font-bold tracking-tight">
              {navTab === 'chats' ? 'Chats' : navTab === 'calls' ? 'Calls' : 'People'}
            </h1>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setNewChatModal({ open: true, mode: 'group' })}
              aria-label="New group"
              title="Create new group"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/15 transition-colors"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingProfile(true);
                setScreenMode('profile');
              }}
              aria-label="Profile"
              className="md:hidden ml-0.5"
            >
              <Avatar uid={me?.id} name={me?.name || 'Me'} size="sm" />
            </button>
          </div>
        </div>

        {/* Search Input + WhatsApp-style Filter Chips */}
        <div className="p-3 space-y-2.5 border-b border-violet-100 dark:border-white/[0.06]">
          <label className="flex items-center gap-2.5 px-3.5 h-10 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] border border-transparent focus-within:border-[#8b5cf6]/60 text-slate-500 dark:text-[#9c92bc]">
            <Search className="w-4 h-4 shrink-0" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder={
                navTab === 'chats'
                  ? 'Ask or search chats'
                  : navTab === 'calls'
                  ? 'Search call history'
                  : 'Search contacts'
              }
              className="w-full bg-transparent outline-none text-sm text-[#141122] dark:text-[#f5f3ff] placeholder:text-slate-500 dark:placeholder:text-[#9c92bc]"
            />
          </label>
          {navTab === 'chats' && (
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#f5f3fa] dark:bg-[#161224]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: totalUnreadChats > 0 ? `Unread (${totalUnreadChats})` : 'Unread' },
                  { id: 'direct', label: 'Direct' },
                  { id: 'groups', label: 'Groups' },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setChatFilter(tabItem.id)}
                  className={`py-1.5 px-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap truncate ${
                    chatFilter === tabItem.id
                      ? 'bg-white dark:bg-[#7c3aed] text-[#141122] dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-[#9c92bc] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* List Content */}
        <div className="flex-1 overflow-y-auto divide-y divide-violet-100/70 dark:divide-white/[0.04] pb-24 md:pb-20">
          {navTab === 'chats' && (
            <>
              {filteredRooms.map((r) => {
                const isSelected = r.id === activeRoom;
                const isGroup = r.type === 'group';
                const hasCall = Boolean(r.activeCall);
                const unreadCount = unreadByRoom[r.id] || 0;
                const isPinned = pinnedRooms.includes(r.id);
                const typingUser = typingByRoom[r.id];
                const lastPreview = r.lastMsg
                  ? r.lastMsg.au
                    ? 'Voice message'
                    : r.lastMsg.cl
                    ? r.lastMsg.cl.v
                      ? 'Video call'
                      : 'Voice call'
                    : r.lastMsg.text
                  : isGroup
                  ? r.isCustomGroup
                    ? `${r.memberCount || 1} members`
                    : `${onlineIds.size} online now`
                  : 'Tap to start chatting';
                return (
                  <div
                    key={r.id}
                    onPointerDown={(e) => {
                      if (e.pointerType === 'mouse' && e.button !== 0) return;
                      startHoldTimer(r, e.clientX, e.clientY);
                    }}
                    onPointerMove={(e) => {
                      if (!holdStartPosRef.current) return;
                      const dx = Math.abs(e.clientX - holdStartPosRef.current.x);
                      const dy = Math.abs(e.clientY - holdStartPosRef.current.y);
                      if (dx > 10 || dy > 10) cancelHoldTimer();
                    }}
                    onPointerUp={() => cancelHoldTimer()}
                    onPointerCancel={() => cancelHoldTimer()}
                    onPointerLeave={() => cancelHoldTimer()}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cancelHoldTimer();
                      setDeleteChatTarget(r);
                    }}
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      selectRoom(r.id);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectRoom(r.id);
                      }
                    }}
                    className={`relative group w-full px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer select-none ${
                      isSelected
                        ? 'bg-violet-50 dark:bg-[#1b1530]'
                        : 'hover:bg-violet-50/50 dark:hover:bg-[#161224]/70'
                    }`}
                  >
                    {holdingRoomId === r.id && (
                      <div
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 h-0.5 bg-gradient-to-r from-[#7c3aed] to-rose-500 animate-hold-2s"
                      />
                    )}
                    <Avatar
                      uid={isGroup ? undefined : r.peerId}
                      srcOverride={r.id === 'main' ? config.pic : undefined}
                      name={r.name}
                      isGroup={isGroup}
                      online={!isGroup && Boolean(r.peerId && onlineIds.has(r.peerId))}
                      size="md"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm truncate">{r.name}</span>
                        {r.lastMsg && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              unreadCount > 0
                                ? 'text-[#7c3aed] dark:text-[#c084fc] font-bold'
                                : 'text-slate-400 dark:text-[#9c92bc]'
                            }`}
                          >
                            {formatClockTime(r.lastMsg.ts)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span
                          className={`text-xs truncate ${
                            typingUser
                              ? 'text-[#7c3aed] dark:text-[#c084fc] font-semibold'
                              : 'text-slate-500 dark:text-[#9c92bc]'
                          }`}
                        >
                          {typingUser
                            ? isGroup
                              ? `${typingUser} typing...`
                              : 'typing...'
                            : isGroup && r.lastMsg
                            ? `${r.lastMsg.name}: ${lastPreview}`
                            : lastPreview}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hasCall && (
                            <span className="text-[11px] font-semibold text-[#7c3aed] dark:text-[#c084fc]">
                              Active call
                            </span>
                          )}
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => togglePinRoom(r.id, e)}
                            aria-label={isPinned ? 'Unpin chat' : 'Pin chat'}
                            title={isPinned ? 'Unpin chat' : 'Pin chat'}
                            className={`w-5 h-5 rounded flex items-center justify-center transition-opacity ${
                              isPinned
                                ? 'text-slate-400 dark:text-[#9c92bc] opacity-100'
                                : 'text-slate-400 opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          {unreadCount > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#7c3aed] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                              {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredRooms.length === 0 && (
                <div className="p-8 text-center space-y-3">
                  <div className="text-sm text-slate-500 dark:text-[#9c92bc]">
                    {chatFilter === 'unread'
                      ? 'All caught up — no unread chats.'
                      : 'No chats match your search.'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewChatModal({ open: true, mode: 'chat' })}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc] text-xs font-semibold hover:bg-[#7c3aed]/25"
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    <span>Start a 1-on-1 chat or group</span>
                  </button>
                </div>
              )}
            </>
          )}

          {navTab === 'calls' && (
            <>
              {filteredCalls.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <PhoneCall className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-medium">No recent calls</div>
                  <p className="text-xs text-slate-500 dark:text-[#9c92bc]">
                    Start a voice or video call from any chat or contact.
                  </p>
                </div>
              ) : (
                filteredCalls.map((c) => {
                  const isOwnCall = me && c.cid === String(me.id);
                  const missed = !isOwnCall && c.cl.r !== 'done';
                  return (
                    <div
                      key={c.mid}
                      className="px-4 py-3 flex items-center gap-3 hover:bg-violet-50/50 dark:hover:bg-[#161224]/70"
                    >
                      <Avatar
                        uid={c.peerId || c.cid}
                        srcOverride={c.room === 'main' ? config.pic : undefined}
                        name={c.room === 'main' ? config.group : c.roomName}
                        isGroup={c.room === 'main'}
                        size="md"
                      />
                      <div className="flex-1 min-w-0">
                        <div className={`font-semibold text-sm truncate ${missed ? 'text-rose-500' : ''}`}>
                          {c.room === 'main' ? `${config.group} · ${c.callerName}` : c.roomName}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#9c92bc] mt-0.5">
                          {missed ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5 text-[#7c3aed] dark:text-[#c084fc] shrink-0" />
                          )}
                          <span className="truncate">
                            {c.cl.r === 'done'
                              ? `${c.cl.v ? 'Video' : 'Voice'} · ${formatDuration(c.cl.d)}`
                              : c.cl.r === 'declined'
                              ? 'Declined'
                              : 'Missed'}{' '}
                            · {formatRelativeTime(c.ts)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startCallInRoom(c.room, false)}
                          aria-label={`Voice call ${c.roomName}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/15"
                        >
                          <Phone className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startCallInRoom(c.room, true)}
                          aria-label={`Video call ${c.roomName}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/15"
                        >
                          <Video className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}

          {navTab === 'people' && (
            <>
              {filteredDirectory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-[#9c92bc]">
                  No other members have joined yet.
                </div>
              ) : (
                filteredDirectory.map((u) => {
                  const isOnline = onlineIds.has(u.id);
                  const dmRoom = me ? makeDmRoomId(me.id, u.id) : 'main';
                  return (
                    <div
                      key={u.id}
                      className="px-4 py-3 flex items-center gap-3 hover:bg-violet-50/50 dark:hover:bg-[#161224]/70"
                    >
                      <Avatar uid={u.id} name={u.name} online={isOnline} size="md" />
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm truncate">{u.name}</div>
                        <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                          @{u.username} · {isOnline ? 'Online' : `Seen ${formatRelativeTime(u.seen)}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setNavTab('chats');
                            selectRoom(dmRoom);
                          }}
                          aria-label={`Message ${u.name}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-[#b4acd2] hover:bg-violet-100 dark:hover:bg-white/10"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startCallInRoom(dmRoom, false)}
                          aria-label={`Voice call ${u.name}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/15"
                        >
                          <Phone className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startCallInRoom(dmRoom, true)}
                          aria-label={`Video call ${u.name}`}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/15"
                        >
                          <Video className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* WhatsApp-style Floating New Chat / New Group Button */}
        {navTab === 'chats' && (
          <button
            type="button"
            onClick={() => setNewChatModal({ open: true, mode: 'chat' })}
            aria-label="New chat or group"
            title="New chat or group"
            className="absolute right-4 bottom-20 md:bottom-5 z-20 w-13 h-13 rounded-2xl bg-gradient-to-br from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white shadow-lg shadow-violet-600/35 flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
          >
            <MessageSquarePlus className="w-6 h-6" />
          </button>
        )}

        {/* Mobile Bottom Tab Navigation */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 min-h-[58px] pb-[env(safe-area-inset-bottom)] bg-white/95 dark:bg-[#0e0c18]/95 backdrop-blur-xl border-t border-violet-200/70 dark:border-violet-400/10 grid grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setNavTab('chats')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] ${
              navTab === 'chats' ? 'text-[#7c3aed] dark:text-[#c084fc]' : 'text-slate-500 dark:text-[#9c92bc]'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[11px] font-medium">Chats</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('calls')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] ${
              navTab === 'calls' ? 'text-[#7c3aed] dark:text-[#c084fc]' : 'text-slate-500 dark:text-[#9c92bc]'
            }`}
          >
            <Phone className="w-5 h-5" />
            <span className="text-[11px] font-medium">Calls</span>
          </button>
          <button
            type="button"
            onClick={() => setNavTab('people')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] ${
              navTab === 'people' ? 'text-[#7c3aed] dark:text-[#c084fc]' : 'text-slate-500 dark:text-[#9c92bc]'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[11px] font-medium">People</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPermPopupMode('settings');
              setPermPopupOpen(true);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] ${
              permPopupOpen ? 'text-[#7c3aed] dark:text-[#c084fc]' : 'text-slate-500 dark:text-[#9c92bc]'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[11px] font-medium">Settings</span>
          </button>
        </nav>
      </section>

      {/* Main Active Chat Pane */}
      <main
        className={`${
          mobileShowChat ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col h-full min-w-0 relative`}
      >
        {/* Chat Top Bar */}
        <header className="px-3 sm:px-5 pt-[calc(0.625rem+env(safe-area-inset-top))] pb-2.5 bg-white/95 dark:bg-[#0e0c18]/95 backdrop-blur-xl border-b border-violet-200/70 dark:border-violet-400/10 flex items-center justify-between gap-3 shrink-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileShowChat(false)}
              aria-label="Back to chats"
              className="md:hidden w-11 h-11 rounded-full flex items-center justify-center hover:bg-violet-50 dark:hover:bg-white/10 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <Avatar
              uid={isGroupRoom ? undefined : currentPeerId}
              srcOverride={activeRoom === 'main' ? config.pic : undefined}
              name={currentRoomName}
              isGroup={isGroupRoom}
              online={!isGroupRoom && currentPeerOnline}
              size="md"
            />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm sm:text-base truncate">
                {currentRoomName}
              </div>
              <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                {typingByRoom[activeRoom]
                  ? `${typingByRoom[activeRoom]} is typing...`
                  : activeRoom === 'main'
                  ? `${onlineIds.size} online`
                  : activeRoom.startsWith('grp:')
                  ? `${currentRoomObj?.memberCount || activeGroupDetail?.members.length || 1} members`
                  : currentPeerOnline
                  ? 'Online'
                  : 'Offline'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => startCallInRoom(activeRoom, true)}
              aria-label="Start video call"
              title="Video call"
              className="w-11 h-11 rounded-full flex items-center justify-center text-slate-600 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/10 hover:text-[#7c3aed] dark:hover:text-[#c084fc] transition-colors"
            >
              <Video className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => startCallInRoom(activeRoom, false)}
              aria-label="Start voice call"
              title="Voice call"
              className="w-11 h-11 rounded-full flex items-center justify-center text-slate-600 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/10 hover:text-[#7c3aed] dark:hover:text-[#c084fc] transition-colors"
            >
              <Phone className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setChatSearchOpen(!chatSearchOpen);
                setChatSearchQuery('');
              }}
              aria-label="Search messages"
              title="Search in chat"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                chatSearchOpen
                  ? 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                  : 'text-slate-600 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setInfoDrawerOpen(!infoDrawerOpen)}
              aria-label="Chat details"
              title="Chat details"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                infoDrawerOpen
                  ? 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                  : 'text-slate-600 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/10'
              }`}
            >
              <Info className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Optional In-Chat Search Bar */}
        {chatSearchOpen && (
          <div className="px-4 py-2 bg-[#f5f3fa] dark:bg-[#141122] border-b border-violet-200 dark:border-violet-400/15 flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={chatSearchQuery}
              onChange={(e) => setChatSearchQuery(e.target.value)}
              placeholder="Search messages in this conversation..."
              autoFocus
              className="flex-1 bg-transparent outline-none text-sm"
            />
            <button
              type="button"
              onClick={() => {
                setChatSearchOpen(false);
                setChatSearchQuery('');
              }}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Close
            </button>
          </div>
        )}

        {/* Active Call Join Banner */}
        {callState && !inCall && (
          <div className="px-4 py-2.5 bg-gradient-to-r from-[#6d28d9] via-[#7c3aed] to-[#9333ea] text-white flex items-center justify-between gap-3 shadow-sm z-10">
            <div className="flex items-center gap-2.5 min-w-0">
              {callState.video ? <Video className="w-4 h-4 shrink-0" /> : <Phone className="w-4 h-4 shrink-0" />}
              <span className="text-xs sm:text-sm font-medium truncate">
                {callState.video ? 'Video' : 'Voice'} call in {callState.roomName} ·{' '}
                {callState.parts.length} {callState.parts.length === 1 ? 'participant' : 'participants'}
              </span>
            </div>
            <button
              type="button"
              onClick={acceptIncomingCall}
              className="px-4 py-1.5 rounded-full bg-white text-[#6d28d9] font-bold text-xs shrink-0 hover:bg-violet-50 transition-colors"
            >
              Join
            </button>
          </div>
        )}

        {/* Messages Feed */}
        <div
          className={`flex-1 overflow-y-auto px-3 sm:px-6 py-4 flex flex-col gap-2 ${
            darkMode ? 'chat-wallpaper-dark' : 'chat-wallpaper-light'
          }`}
        >
          {systemBanner && (
            <div className="self-center px-3.5 py-1 rounded-lg bg-white/90 dark:bg-[#141122] text-xs text-slate-600 dark:text-[#9c92bc] shadow-xs">
              {systemBanner}
            </div>
          )}

          {displayedMessages.length === 0 ? (
            <div className="my-auto mx-auto max-w-xs text-center space-y-3 p-6 rounded-2xl bg-white/85 dark:bg-[#141122]/90 backdrop-blur-xs border border-violet-200/70 dark:border-violet-400/15">
              <div className="w-12 h-12 rounded-full bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc] flex items-center justify-center mx-auto">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div className="font-display font-semibold text-sm">
                {chatSearchQuery ? 'No matching messages' : `Start talking in ${currentRoomName}`}
              </div>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc]">
                Send a message, hold the mic for a voice note, or start a live video call.
              </p>
            </div>
          ) : (
            displayedMessages.map((msg) => (
              <MessageBubble
                key={msg.mid}
                msg={msg}
                myCid={String(me?.id || '')}
                token={token || ''}
                isGroup={isGroupRoom}
                onReact={(mid, emoji) => socket?.emit('react', { room: activeRoom, mid, emoji })}
                onDelete={(mid) => socket?.emit('del', { room: activeRoom, mid })}
                onReply={(m) => setReplyTo({ mid: m.mid, name: m.name, text: m.au ? 'Voice message' : m.text })}
                onCopy={async (txt) => {
                  try {
                    await navigator.clipboard.writeText(txt);
                    showToast('Copied to clipboard');
                  } catch {
                    showToast('Could not copy');
                  }
                }}
                onCallback={(v) => startCallInRoom(activeRoom, v)}
                onOpenDm={(cid) => {
                  const targetId = Number(cid);
                  if (me && Number.isFinite(targetId) && targetId !== me.id) {
                    setNavTab('chats');
                    selectRoom(makeDmRoomId(me.id, targetId));
                  }
                }}
                onToast={showToast}
              />
            ))
          )}
          <div ref={msgsEndRef} />
        </div>

        {/* Reply Preview Bar */}
        {replyTo && (
          <div className="px-4 py-2 bg-[#f5f3fa] dark:bg-[#141122] border-t border-violet-200 dark:border-violet-400/15 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#7c3aed] dark:text-[#c084fc]">Replying to {replyTo.name}</div>
              <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">{replyTo.text}</div>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Message Composer */}
        <form
          onSubmit={handleSendMessage}
          className="relative px-3 sm:px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#0e0c18]/95 backdrop-blur-xl border-t border-violet-200/70 dark:border-violet-400/10 flex items-center gap-2 shrink-0"
        >
          {!isRecordingVoice && (
            <>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setEmojiMenuOpen(!emojiMenuOpen)}
                  aria-label="Insert emoji"
                  className="w-11 h-11 rounded-full flex items-center justify-center text-slate-500 dark:text-[#9c92bc] hover:bg-violet-50 dark:hover:bg-white/10"
                >
                  <Smile className="w-5 h-5" />
                </button>
                {emojiMenuOpen && (
                  <div className="absolute bottom-13 left-0 z-30 w-64 p-2.5 rounded-2xl bg-white dark:bg-[#141122] border border-violet-200 dark:border-violet-400/20 shadow-xl grid grid-cols-5 gap-1">
                    {COMPOSER_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setDraft((prev) => prev + em)}
                        className="w-10 h-10 rounded-lg text-xl hover:bg-violet-50 dark:hover:bg-white/10 flex items-center justify-center"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <input
                type="text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder="Type a message"
                className="flex-1 h-11 px-4 rounded-full bg-[#f5f3fa] dark:bg-[#161224] border border-transparent focus:border-[#8b5cf6]/50 text-sm outline-none text-[#141122] dark:text-[#f5f3ff] placeholder:text-slate-500 dark:placeholder:text-[#9c92bc]"
              />
            </>
          )}

          {draft.trim() && !isRecordingVoice ? (
            <button
              type="submit"
              aria-label="Send message"
              className="w-11 h-11 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white flex items-center justify-center shadow-md shadow-violet-600/25 transition-transform active:scale-95 shrink-0"
            >
              <Send className="w-5 h-5" />
            </button>
          ) : (
            <VoiceRecorder
              token={token || ''}
              room={activeRoom}
              onError={showToast}
              onRecordingStateChange={setIsRecordingVoice}
            />
          )}
        </form>
      </main>

      {/* Collapsible Conversation Details Drawer (PC & Mobile overlay) */}
      {infoDrawerOpen && (
        <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-80 xl:static xl:z-auto bg-white dark:bg-[#0e0c18] border-l border-violet-200/70 dark:border-violet-400/10 flex flex-col shrink-0">
          <div className="px-4 py-3.5 border-b border-violet-200/60 dark:border-violet-400/10 flex items-center justify-between">
            <span className="font-display font-semibold text-sm">Conversation Details</span>
            <button
              type="button"
              onClick={() => setInfoDrawerOpen(false)}
              aria-label="Close details"
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-violet-50 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            <div className="flex flex-col items-center text-center space-y-2">
              <Avatar
                uid={isGroupRoom ? undefined : currentPeerId}
                srcOverride={activeRoom === 'main' ? config.pic : undefined}
                name={currentRoomName}
                isGroup={isGroupRoom}
                online={!isGroupRoom && currentPeerOnline}
                size="xl"
              />
              <div className="font-display font-bold text-lg">{currentRoomName}</div>
              <div className="text-xs text-slate-500 dark:text-[#9c92bc]">
                {activeRoom === 'main'
                  ? `Group Lounge · ${onlineIds.size} online`
                  : activeRoom.startsWith('grp:')
                  ? `Group · ${activeGroupDetail?.members.length || currentRoomObj?.memberCount || 1} members`
                  : currentPeerOnline
                  ? 'Online now'
                  : 'Direct conversation'}
              </div>
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => startCallInRoom(activeRoom, false)}
                  className="px-4 py-2 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] hover:bg-[#7c3aed]/15 hover:text-[#7c3aed] dark:hover:text-[#c084fc] text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCallInRoom(activeRoom, true)}
                  className="px-4 py-2 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] hover:bg-[#7c3aed]/15 hover:text-[#7c3aed] dark:hover:text-[#c084fc] text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <Video className="w-4 h-4" />
                  <span>Video</span>
                </button>
              </div>
            </div>

            {isGroupRoom && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-500 dark:text-[#9c92bc]">
                    Members ({activeRoom === 'main' ? directory.length : activeGroupDetail?.members.length || 0})
                  </div>
                  {activeRoom.startsWith('grp:') && (
                    <button
                      type="button"
                      onClick={() => setNewChatModal({ open: true, mode: 'add_members' })}
                      className="text-xs font-semibold text-[#7c3aed] dark:text-[#c084fc] hover:underline flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {(activeRoom === 'main'
                    ? directory.slice(0, 12).map((u) => ({
                        id: u.id,
                        name: u.name,
                        username: u.username,
                        role: 'member' as const,
                        online: onlineIds.has(u.id),
                      }))
                    : activeGroupDetail?.members || []
                  ).map((u) => {
                    const isOnline = onlineIds.has(u.id) || u.online;
                    const dmRoom = me ? makeDmRoomId(me.id, u.id) : 'main';
                    return (
                      <div
                        key={u.id}
                        className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-violet-50/70 dark:hover:bg-[#161224]"
                      >
                        <Avatar uid={u.id} name={u.name} online={isOnline} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {u.name} {u.id === me?.id ? '(You)' : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9c92bc] truncate">
                            @{u.username}
                            {u.role === 'admin' ? ' · Admin' : ''}
                          </div>
                        </div>
                        {u.id !== me?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setInfoDrawerOpen(false);
                              selectRoom(dmRoom);
                            }}
                            aria-label={`Message ${u.name}`}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#7c3aed] dark:hover:text-[#c084fc]"
                          >
                            <MessageSquare className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-500 dark:text-[#9c92bc]">
                Shared Links ({sharedLinks.length})
              </div>
              {sharedLinks.length === 0 ? (
                <div className="text-xs text-slate-400 dark:text-[#9c92bc]">No links shared yet.</div>
              ) : (
                <div className="space-y-2">
                  {sharedLinks.slice(-6).reverse().map((m) => (
                    <a
                      key={m.mid}
                      href={m.pv?.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] hover:bg-violet-100/70 dark:hover:bg-white/5 transition-colors"
                    >
                      <Link2 className="w-4 h-4 text-[#7c3aed] dark:text-[#c084fc] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{m.pv?.title || m.pv?.site || m.pv?.url}</div>
                        <div className="text-[11px] text-slate-400 truncate">{m.pv?.site}</div>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Full-Screen / Floating PiP WebRTC Call Overlay */}
      <CallOverlay
        socket={socket}
        mySid={mySid}
        myName={me?.name || 'You'}
        myCid={String(me?.id || '')}
        iceServers={config.iceServers}
        callState={callState}
        inCall={inCall}
        dismissed={dismissedCall}
        localStream={localStream}
        onAccept={acceptIncomingCall}
        onDecline={declineIncomingCall}
        onHangup={hangupCall}
        onLocalStreamUpdate={setLocalStream}
        onToast={showToast}
      />

      {/* Admin Console Modal (URL /admin only, no UI button) */}
      {adminOpen && (
        <AdminConsoleModal
          open={adminOpen}
          onClose={() => setAdminOpen(false)}
          onToast={showToast}
        />
      )}

      {/* Device Backup, Notifications & Settings Popup */}
      <PermissionPopupModal
        open={permPopupOpen}
        uid={me?.id ?? null}
        mode={permPopupMode}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode(!darkMode)}
        onEditProfile={() => {
          setEditingProfile(true);
          setScreenMode('profile');
        }}
        onLogout={handleLogout}
        onClose={() => {
          if (me?.id) markPermissionPromptSeen(me.id);
          setPermPopupOpen(false);
        }}
        onToast={showToast}
      />

      {/* 2-Second Tap-and-Hold Delete Chat Confirmation Popup */}
      {deleteChatTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="voxa-delete-chat-title"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#100d1b] border border-violet-200 dark:border-violet-400/20 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 id="voxa-delete-chat-title" className="font-display text-base font-bold truncate">
                  {deleteChatTarget.id === 'main'
                    ? `Clear "${deleteChatTarget.name}"?`
                    : deleteChatTarget.type === 'group'
                    ? `Delete group "${deleteChatTarget.name}"?`
                    : `Delete chat with ${deleteChatTarget.name}?`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#9c92bc] mt-0.5">
                  {deleteChatTarget.id === 'main'
                    ? 'Clears saved messages in this chat from your device.'
                    : 'Removes this chat and its saved messages from your device.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setDeleteChatTarget(null)}
                disabled={deleteChatBusy}
                className="flex-1 h-11 rounded-xl bg-violet-50 dark:bg-[#181329] text-sm font-semibold text-slate-700 dark:text-[#b4acd2] hover:bg-violet-100 dark:hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteChat}
                disabled={deleteChatBusy}
                className="flex-1 h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>{deleteChatBusy ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New 1-on-1 Chat / New Group Modal */}
      {me && token && (
        <NewChatGroupModal
          open={newChatModal.open}
          initialMode={newChatModal.mode}
          token={token}
          myId={me.id}
          directory={directory}
          onlineIds={onlineIds}
          targetGroupId={activeRoom.startsWith('grp:') ? activeRoom : undefined}
          targetGroupName={currentRoomName}
          existingMemberIds={activeGroupDetail?.members.map((m) => m.id) || []}
          onClose={() => setNewChatModal((prev) => ({ ...prev, open: false }))}
          onStartDm={(dmRoomId) => {
            setNavTab('chats');
            selectRoom(dmRoomId);
          }}
          onGroupCreated={(groupId) => {
            setNavTab('chats');
            refreshSidebarData();
            selectRoom(groupId);
          }}
          onMembersAdded={(groupId) => {
            refreshSidebarData();
            refreshGroupDetail(groupId);
          }}
          onToast={showToast}
        />
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#141122] border border-violet-400/25 text-white text-xs font-medium shadow-lg">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
