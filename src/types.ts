export interface UserMe {
  id: number;
  username: string;
  name: string;
  av: boolean;
}

export interface DirectoryUser {
  id: number;
  username: string;
  name: string;
  av: boolean;
  online: boolean;
  seen: number | null;
}

export interface LinkPreview {
  url: string;
  site?: string;
  title?: string;
  desc?: string;
  image?: string;
}

export interface CallLogMeta {
  v: boolean; // video
  r: 'done' | 'declined' | 'missed' | 'cancel';
  d: number; // duration seconds
}

export interface ReplyMeta {
  mid: string;
  name: string;
  text: string;
}

export type ReactionTuple = [string, string, string]; // [uid, emoji, displayName]

export interface ChatMessage {
  mid: string;
  room: string;
  cid: string;
  name: string;
  text: string;
  ts: number;
  seq: number;
  pv?: LinkPreview;
  au?: number;
  dur?: number;
  wv?: string;
  cl?: CallLogMeta;
  rx?: ReactionTuple[];
  reply?: ReplyMeta;
  pd?: boolean;
}

export interface CallParticipant {
  id: string; // socket id
  cid: string; // user id
  name: string;
}

export interface ActiveCallState {
  room: string;
  roomName: string;
  video: boolean;
  starter: string;
  starter_cid: string;
  starter_name: string;
  ringing: boolean;
  parts: CallParticipant[];
  startedAt: number;
}

export interface RoomSummary {
  id: string;
  type: 'group' | 'dm';
  isCustomGroup?: boolean;
  name: string;
  memberCount?: number;
  peerId?: number;
  peerUsername?: string;
  peerOnline?: boolean;
  lastMsg?: {
    text: string;
    ts: number;
    name: string;
    cid?: string;
    au?: boolean;
    cl?: CallLogMeta;
  };
  activeCall?: ActiveCallState | null;
}

export interface GroupDetail {
  id: string;
  name: string;
  creatorUid: number;
  ts: number;
  members: Array<{
    id: number;
    username: string;
    name: string;
    role: 'admin' | 'member';
    online: boolean;
  }>;
}

export interface CallHistoryItem {
  mid: string;
  room: string;
  roomName: string;
  peerId?: number;
  cid: string;
  callerName: string;
  ts: number;
  cl: CallLogMeta;
}

export interface IceConfig {
  iceServers: RTCIceServer[];
  group: string;
  pic: string;
}

export interface AdminUserRow {
  id: number;
  username: string;
  name: string;
  ts: number | null;
  seen: number | null;
  msgs: number;
  banned: boolean;
  online: boolean;
}

export interface AdminBanRow {
  uname: string;
  name: string;
  ts: number;
  uid: number | null;
}

export interface AdminMsgRow {
  mid: string;
  room: string;
  cid: string;
  name: string;
  text: string;
  ts: number;
  voice: boolean;
}

export interface AdminDashboardData {
  group: string;
  now: number;
  online: number;
  users_total: number;
  msgs_total: number;
  voice_total: number;
  db_mb: number;
  banned_total: number;
  users: AdminUserRow[];
  bans: AdminBanRow[];
  msgs: AdminMsgRow[];
}
