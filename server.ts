import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import Database from 'better-sqlite3';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import dotenv from 'dotenv';
import { renderAdminHtml } from './adminHtml.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || '.';
const DB_PATH = path.resolve(DATA_DIR, 'chat.db');
const GROUP_NAME = (process.env.GROUP_NAME || 'Voxa Lounge').trim().slice(0, 30) || 'Voxa Lounge';
const GROUP_PIC_RAW = (process.env.GROUP_PIC || '').trim();
const GROUP_PIC = /^https?:\/\//i.test(GROUP_PIC_RAW) ? GROUP_PIC_RAW : '';
const GATE_PASS = process.env.GATE_PASS || '';
const ENV_ADMIN_PASS = (process.env.ADMIN_PASS || '').trim();
const SERVER_SECRET = (process.env.SECRET_KEY || '').trim() || crypto.randomBytes(32).toString('hex');

function normPw(v: unknown): string {
  return String(v ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .trim()
    .toLowerCase();
}

const GATE_N = normPw(GATE_PASS);
const GATE_H = GATE_PASS ? crypto.createHash('sha256').update(GATE_PASS).digest('hex') : '';
const GATE_TTL = Math.max(0.01, Number(process.env.GATE_HOURS || 12) || 12) * 3600;
const PRESENT_GRACE = 300;
const MAX_AUDIO = 4_000_000;

// Password hashing via Node scrypt
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const target = Buffer.from(hashHex, 'hex');
    return derived.length === target.length && crypto.timingSafeEqual(derived, target);
  } catch {
    return false;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function gatePasswordOk(p: string): boolean {
  if (!GATE_PASS) return true;
  if (safeEqual(p, GATE_PASS)) return true;
  return Boolean(GATE_N) && safeEqual(normPw(p), GATE_N);
}

// SQLite setup
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH, { timeout: 15000 });
try {
  db.pragma('journal_mode = WAL');
} catch {
  // Ignore if not supported
}

db.exec(`
  create table if not exists users(
    id integer primary key autoincrement,
    username text unique,
    pw text,
    name text,
    avatar text,
    ts integer,
    seen integer
  );
  create table if not exists sess(
    token text primary key,
    uid integer
  );
  create table if not exists msgs(
    seq integer primary key autoincrement,
    room text,
    mid text,
    cid text,
    name text,
    text text,
    ts integer,
    pv text,
    au integer,
    dur integer,
    wv text,
    cl text,
    reply text
  );
  create index if not exists msgs_room on msgs(room, seq);
  create table if not exists gate(
    uid integer primary key,
    h text,
    ts integer,
    seen integer
  );
  create table if not exists audio(
    id integer primary key autoincrement,
    mime text,
    data blob
  );
  create table if not exists reactions(
    mid text,
    uid integer,
    emoji text,
    ts integer,
    primary key(mid, uid)
  );
  create table if not exists dels(
    n integer primary key autoincrement,
    mid text,
    room text
  );
  create table if not exists bans(
    uname text primary key,
    uid integer,
    name text,
    ts integer
  );
  create table if not exists meta(
    k text primary key,
    v text
  );
  create table if not exists groups_tbl(
    id text primary key,
    name text not null,
    creator_uid integer not null,
    ts integer not null
  );
  create table if not exists group_members(
    gid text not null,
    uid integer not null,
    role text default 'member',
    ts integer not null,
    primary key(gid, uid)
  );
  create index if not exists group_members_uid on group_members(uid);
  create table if not exists deleted_chats(
    uid integer not null,
    room text not null,
    cleared_seq integer not null default 0,
    ts integer not null,
    primary key(uid, room)
  );
`);

// Ensure columns exist if migrating an existing chat.db from Python version
for (const col of ['reply text']) {
  try {
    db.exec(`alter table msgs add column ${col}`);
  } catch {
    // already exists
  }
}
for (const col of ['room text']) {
  try {
    db.exec(`alter table dels add column ${col}`);
  } catch {
    // already exists
  }
}

// Rate limiter
const hits = new Map<string, number[]>();
function clientIp(req: Request): string {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.trim()) {
    return xf.split(',').pop()!.trim();
  }
  return req.ip || req.socket.remoteAddress || '?';
}

function isBlocked(key: string, limit: number, windowSec: number): boolean {
  const now = Date.now() / 1000;
  if (hits.size > 5000) hits.clear();
  const fresh = (hits.get(key) || []).filter((t) => now - t < windowSec);
  hits.set(key, fresh);
  return fresh.length >= limit;
}

function recordHit(key: string): void {
  const arr = hits.get(key) || [];
  arr.push(Date.now() / 1000);
  hits.set(key, arr);
}

// Types & in-memory real-time state
interface UserRow {
  id: number;
  username: string;
  pw: string;
  name: string | null;
  avatar: string | null;
  ts: number | null;
  seen: number | null;
}

interface SocketUser {
  sid: string;
  cid: string;
  uid: number;
  username: string;
  name: string;
  rooms: Set<string>;
}

interface CallRecord {
  room: string;
  video: boolean;
  starter: string;
  starter_cid: string;
  starter_name: string;
  parts: Set<string>;
  declined: Set<string>;
  connected: boolean;
  t0: number;
  timer?: NodeJS.Timeout;
}

const activeSockets = new Map<string, SocketUser>();
const activeCalls = new Map<string, CallRecord>();
const touchedGate = new Map<number, number>();

function getGroupMemberIds(gid: string): number[] {
  const rows = db.prepare('select uid from group_members where gid = ?').all(gid) as { uid: number }[];
  return rows.map((r) => r.uid);
}

function canAccessRoom(uid: number, room: string): boolean {
  if (room === 'main') return true;
  if (room.startsWith('dm:')) {
    const parts = room.split(':');
    if (parts.length !== 3) return false;
    const a = Number(parts[1]);
    const b = Number(parts[2]);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0 || a === b) return false;
    return uid === a || uid === b;
  }
  if (room.startsWith('grp:')) {
    const row = db.prepare('select 1 from group_members where gid = ? and uid = ?').get(room, uid);
    return Boolean(row);
  }
  return false;
}

function dmPeerId(uid: number, room: string): number | null {
  if (!room.startsWith('dm:')) return null;
  const parts = room.split(':');
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  return a === uid ? b : b === uid ? a : null;
}

function roomDisplayName(room: string, viewerUid?: number): string {
  if (room === 'main') return GROUP_NAME;
  if (room.startsWith('grp:')) {
    const g = db.prepare('select name from groups_tbl where id = ?').get(room) as { name: string } | undefined;
    if (g) return g.name;
    return 'Group Chat';
  }
  if (room.startsWith('dm:') && viewerUid) {
    const peerId = dmPeerId(viewerUid, room);
    if (peerId) {
      const peer = db.prepare('select name, username from users where id = ?').get(peerId) as { name: string | null; username: string } | undefined;
      if (peer) return peer.name || peer.username;
    }
  }
  return 'Direct Call';
}

function userByToken(token: string | undefined | null): UserRow | null {
  if (!token) return null;
  const row = db
    .prepare(
      `select u.* from sess s join users u on u.id = s.uid
       where s.token = ? and lower(u.username) not in (select uname from bans)`
    )
    .get(token) as UserRow | undefined;
  return row || null;
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const xTok = req.headers['x-token'];
  if (typeof xTok === 'string' && xTok.trim()) return xTok.trim();
  return null;
}

function meJson(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    name: u.name || u.username,
    av: Boolean(u.avatar),
  };
}

function isUserOnline(uid: number): boolean {
  const cid = String(uid);
  for (const s of activeSockets.values()) {
    if (s.cid === cid) return true;
  }
  return false;
}

function touchGate(uid: number, force = false): void {
  if (!GATE_PASS) return;
  const now = Date.now() / 1000;
  if (!force && now - (touchedGate.get(uid) || 0) < 20) return;
  touchedGate.set(uid, now);
  try {
    db.prepare('update gate set seen = ? where uid = ?').run(Math.floor(now), uid);
  } catch {
    // ignore
  }
}

function grantGate(uid: number): void {
  const now = Math.floor(Date.now() / 1000);
  db.prepare('insert or replace into gate(uid, h, ts, seen) values(?, ?, ?, ?)').run(uid, GATE_H, now, now);
}

function isGateUnlocked(uid: number): boolean {
  if (!GATE_PASS) return true;
  const r = db.prepare('select h, ts, seen from gate where uid = ?').get(uid) as { h: string; ts: number; seen: number } | undefined;
  const now = Date.now() / 1000;
  if (r && r.h === GATE_H && now - (r.ts || 0) < GATE_TTL) return true;
  if (isUserOnline(uid) || (r && r.seen && now - r.seen < PRESENT_GRACE)) {
    try {
      grantGate(uid);
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

function getClearedSeq(uid: number | undefined, room: string): number {
  if (!uid) return 0;
  const row = db
    .prepare('select cleared_seq from deleted_chats where uid = ? and room = ?')
    .get(uid, room) as { cleared_seq: number } | undefined;
  return row ? Number(row.cleared_seq || 0) : 0;
}

function loadMessages(room: string, afterSeq = 0, uid?: number) {
  const minSeq = Math.max(afterSeq, getClearedSeq(uid, room));
  const rows = db
    .prepare('select * from msgs where room = ? and seq > ? order by seq asc')
    .all(room, minSeq) as any[];
  if (!rows.length) return [];

  const rxStmt = db.prepare(
    `select r.mid, r.uid, r.emoji, coalesce(nullif(u.name, ''), u.username) as n
     from reactions r join users u on u.id = r.uid
     where r.mid in (select mid from msgs where room = ? and seq > ?)
     order by r.ts asc`
  );
  const rxMap = new Map<string, [string, string, string][]>();
  for (const x of rxStmt.all(room, minSeq) as any[]) {
    const arr = rxMap.get(x.mid) || [];
    arr.push([String(x.uid), x.emoji, x.n]);
    rxMap.set(x.mid, arr);
  }

  return rows.map((r) => {
    const m: any = {
      mid: r.mid,
      room: r.room,
      cid: r.cid,
      name: r.name,
      text: r.text || '',
      ts: r.ts,
      seq: r.seq,
    };
    if (r.pv) {
      try {
        m.pv = JSON.parse(r.pv);
      } catch {}
    }
    if (r.au) {
      m.au = r.au;
      m.dur = r.dur || 0;
      if (r.wv) m.wv = r.wv;
    }
    if (r.cl) {
      try {
        m.cl = JSON.parse(r.cl);
      } catch {}
    }
    if (r.reply) {
      try {
        m.reply = JSON.parse(r.reply);
      } catch {}
    }
    const rx = rxMap.get(r.mid);
    if (rx && rx.length) m.rx = rx;
    return m;
  });
}

function roomRxMap(room: string) {
  const rows = db
    .prepare(
      `select r.mid, r.uid, r.emoji, coalesce(nullif(u.name, ''), u.username) as n
       from reactions r
       join users u on u.id = r.uid
       join msgs m on m.mid = r.mid
       where m.room = ?
       order by r.ts asc`
    )
    .all(room) as any[];
  const out: Record<string, [string, string, string][]> = {};
  for (const x of rows) {
    if (!out[x.mid]) out[x.mid] = [];
    out[x.mid].push([String(x.uid), x.emoji, x.n]);
  }
  return out;
}

function delSync(room: string, dv: number, fresh: boolean): { dels: string[]; dv: number } {
  if (fresh) {
    const row = db.prepare('select coalesce(max(n), 0) as mx from dels').get() as { mx: number };
    return { dels: [], dv: row.mx };
  }
  const rows = db
    .prepare('select n, mid from dels where n > ? and (room is null or room = ?) order by n asc limit 500')
    .all(dv, room) as { n: number; mid: string }[];
  return {
    dels: rows.map((r) => r.mid),
    dv: rows.length ? rows[rows.length - 1].n : dv,
  };
}

// SSRF-safe IP validation for link previews
function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a >= 224) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return false;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('ff')) return false;
    if (lower.startsWith('::ffff:')) {
      return isPublicIp(lower.slice(7));
    }
    return true;
  }
  return false;
}

async function safeFetchText(rawUrl: string, maxBytes = 400_000): Promise<{ finalUrl: string; body: string } | null> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;

    if (net.isIP(parsed.hostname)) {
      if (!isPublicIp(parsed.hostname)) return null;
    } else {
      try {
        const records = await dns.lookup(parsed.hostname, { all: true });
        if (!records.length || records.some((r) => !isPublicIp(r.address))) return null;
      } catch {
        return null;
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'facebookexternalhit/1.1',
          'Accept-Language': 'en',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return null;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      if (!resp.ok) return null;

      const reader = resp.body?.getReader();
      if (!reader) return null;
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          chunks.push(value);
          if (total >= maxBytes) {
            await reader.cancel();
            break;
          }
        }
      }
      const body = Buffer.concat(chunks).toString('utf8');
      return { finalUrl: currentUrl, body };
    } catch {
      clearTimeout(timeout);
      return null;
    }
  }
  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

async function getLinkPreview(url: string) {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
  const pv: Record<string, string | undefined> = { url, site: host };

  let oembedUrl: string | null = null;
  if (host.endsWith('tiktok.com')) {
    oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
  } else if (host.endsWith('youtube.com') || host === 'youtu.be') {
    oembedUrl = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`;
  }

  if (oembedUrl) {
    const r = await safeFetchText(oembedUrl);
    if (r) {
      try {
        const d = JSON.parse(r.body);
        pv.title = d.title;
        pv.image = d.thumbnail_url;
        pv.site = d.provider_name || host;
        pv.desc = d.author_name;
      } catch {
        // fallback below
      }
    }
  }

  if (!pv.title) {
    const r = await safeFetchText(url);
    if (r) {
      const h = r.body;
      const og = (k: string) => {
        const m1 = h.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)`, 'i'));
        const m2 = h.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${k}["']`, 'i'));
        const m = m1 || m2;
        return m ? decodeHtmlEntities(m[1]) : undefined;
      };
      pv.title = og('og:title') || og('twitter:title');
      pv.image = og('og:image') || og('twitter:image');
      pv.site = og('og:site_name') || host;
      pv.desc = og('og:description');
      if (!pv.title) {
        const t = h.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (t) pv.title = decodeHtmlEntities(t[1]);
      }
    }
  }

  for (const k of ['title', 'desc', 'site'] as const) {
    if (pv[k]) pv[k] = String(pv[k]).slice(0, 160);
  }
  if (pv.image && !/^https?:\/\//i.test(pv.image)) {
    delete pv.image;
  }
  if (!pv.title && !pv.desc && !pv.image) return null;
  return pv;
}

// ICE / TURN Servers
let cfCache: { list: RTCIceServer[] | null; at: number; tryAt: number } = { list: null, at: 0, tryAt: 0 };
async function getCfIce(): Promise<RTCIceServer[] | null> {
  const kid = (process.env.TURN_CF_ID || '').trim();
  const tok = (process.env.TURN_CF_TOKEN || '').trim();
  if (!kid || !tok) return null;
  const now = Date.now() / 1000;
  if (cfCache.list && now - cfCache.at < 6 * 3600) return cfCache.list;
  if (now - cfCache.tryAt < 30) return cfCache.list;
  cfCache.tryAt = now;
  try {
    const resp = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(kid)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 86400 }),
      }
    );
    const d: any = await resp.json();
    let ice = d?.iceServers ?? d;
    if (!Array.isArray(ice)) ice = [ice];
    ice = ice.filter((x: any) => x && x.urls);
    if (!ice.some((x: any) => x.credential)) return cfCache.list;
    cfCache.list = ice;
    cfCache.at = now;
    return ice;
  } catch {
    return cfCache.list;
  }
}

async function getIceServers(): Promise<RTCIceServer[]> {
  const cf = await getCfIce();
  if (cf) return [...cf, { urls: 'stun:stun.l.google.com:19302' }];
  const list: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const turnUrls = (process.env.TURN_URL || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (turnUrls.length) {
    list.push({
      urls: turnUrls,
    });
  }
  return list;
}

// Group pic cache
let picCache: { data: Buffer; mime: string } | null = null;
let lastPicTry = 0;
async function ensureGroupPic() {
  if (!GROUP_PIC || picCache || Date.now() - lastPicTry < 30_000) return;
  lastPicTry = Date.now();
  try {
    const r = await fetch(GROUP_PIC, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const mime = r.headers.get('content-type') || '';
    if (r.ok && mime.startsWith('image/')) {
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 0 && buf.length <= 3_000_000) {
        picCache = { data: buf, mime: mime.split(';')[0] };
      }
    }
  } catch {
    // ignore
  }
}
ensureGroupPic();

// Express & HTTP Server
const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: { origin: false },
  pingInterval: 10000,
  pingTimeout: 25000,
});

app.set('trust proxy', 1);
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(express.json({ limit: '1mb' }));

function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const tok = extractBearer(req);
  const user = userByToken(tok);
  if (!user) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  (req as any).user = user;
  (req as any).token = tok;
  next();
}

// Config endpoint
app.get('/api/config', async (_req, res) => {
  ensureGroupPic();
  const iceServers = await getIceServers();
  const pic = picCache ? '/api/gpic' : GROUP_PIC;
  res.json({
    iceServers,
    group: GROUP_NAME,
    pic,
  });
});

app.get('/api/gpic', (_req, res) => {
  if (!picCache) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', picCache.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(picCache.data);
});

// Auth routes
app.post('/api/register', (req, res) => {
  const ip = clientIp(req);
  if (isBlocked('reg:' + ip, 60, 3600)) {
    res.status(429).json({ error: 'Too many sign-ups from this network. Try again later.' });
    return;
  }
  const u = String(req.body?.username || '').trim().replace(/\s+/g, ' ');
  const p = String(req.body?.password || '');
  if (!/^[A-Za-z0-9_. ]{3,20}$/.test(u)) {
    res.status(400).json({ error: 'Username: 3-20 letters, numbers, spaces, . or _' });
    return;
  }
  if (p.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  const banned = db.prepare('select 1 from bans where uname = lower(?)').get(u);
  if (banned) {
    res.status(403).json({ error: 'banned' });
    return;
  }
  const existing = db.prepare('select 1 from users where lower(username) = lower(?)').get(u);
  if (existing) {
    res.status(400).json({ error: 'Username already taken' });
    return;
  }
  const now = Date.now();
  try {
    const info = db
      .prepare('insert into users(username, pw, name, ts, seen) values(?, ?, ?, ?, ?)')
      .run(u, hashPassword(p), u, now, now);
    const uid = Number(info.lastInsertRowid);
    recordHit('reg:' + ip);
    const tok = crypto.randomBytes(32).toString('base64url');
    db.prepare('insert into sess(token, uid) values(?, ?)').run(tok, uid);
    const row = userByToken(tok)!;
    res.json({ token: tok, me: meJson(row) });
  } catch {
    res.status(400).json({ error: 'Username already taken' });
  }
});

app.post('/api/login', (req, res) => {
  const u = String(req.body?.username || '').trim().replace(/\s+/g, ' ');
  const p = String(req.body?.password || '');
  const key = 'login:' + clientIp(req) + ':' + u.toLowerCase().slice(0, 20);
  if (isBlocked(key, 10, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    return;
  }
  const r = db.prepare('select * from users where lower(username) = lower(?)').get(u) as UserRow | undefined;
  if (!r || !verifyPassword(p, r.pw)) {
    recordHit(key);
    res.status(400).json({ error: 'Wrong username or password' });
    return;
  }
  const banned = db.prepare('select 1 from bans where uname = lower(?)').get(r.username);
  if (banned) {
    res.status(403).json({ error: 'banned' });
    return;
  }
  db.prepare('update users set seen = ? where id = ?').run(Date.now(), r.id);
  const tok = crypto.randomBytes(32).toString('base64url');
  db.prepare('insert into sess(token, uid) values(?, ?)').run(tok, r.id);
  res.json({ token: tok, me: meJson(r) });
});

app.get('/api/me', authMiddleware, (req, res) => {
  res.json({ me: meJson((req as any).user) });
});

app.post('/api/logout', (req, res) => {
  const tok = extractBearer(req) || req.body?.token;
  if (tok) {
    db.prepare('delete from sess where token = ?').run(String(tok));
  }
  res.json({ ok: true });
});

app.post('/api/gate', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (isGateUnlocked(u.id)) {
    res.json({ ok: true });
    return;
  }
  const p = req.body?.password;
  if (p === undefined || p === null) {
    res.json({ need: true });
    return;
  }
  if (isBlocked(`gate:${u.id}`, 8, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    return;
  }
  if (!gatePasswordOk(String(p))) {
    recordHit(`gate:${u.id}`);
    res.status(400).json({ error: 'Wrong password' });
    return;
  }
  grantGate(u.id);
  res.json({ ok: true });
});

app.post('/api/profile', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  const tok: string = (req as any).token;
  const name = String(req.body?.name || '').trim().slice(0, 20) || u.username;
  let av: string | null = null;
  const rawAv = req.body?.avatar;
  if (typeof rawAv === 'string' && rawAv.length <= 260_000 && /^data:image\/(png|jpeg|webp|gif);base64,/.test(rawAv)) {
    const b64 = rawAv.split(',', 2)[1];
    try {
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 0 && buf.toString('base64') === b64.replace(/\s+/g, '')) {
        av = rawAv;
      }
    } catch {
      av = null;
    }
  }
  db.prepare('update users set name = ?, avatar = coalesce(?, avatar) where id = ?').run(name, av, u.id);
  const updated = userByToken(tok)!;
  res.json({ me: meJson(updated) });
});

app.get('/avatar/:uid', (req, res) => {
  const uid = Number(req.params.uid);
  if (!Number.isInteger(uid)) {
    res.status(404).end();
    return;
  }
  const r = db.prepare('select avatar from users where id = ?').get(uid) as { avatar: string | null } | undefined;
  if (!r || !r.avatar) {
    res.status(404).end();
    return;
  }
  const [head, b64] = r.avatar.split(',', 2);
  const mime = head.slice(5).split(';')[0];
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) {
    res.status(404).end();
    return;
  }
  try {
    const buf = Buffer.from(b64, 'base64');
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.send(buf);
  } catch {
    res.status(404).end();
  }
});

// Rooms, directory, and call logs API
app.get('/api/directory', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const rows = db
    .prepare(
      `select id, username, name, avatar, seen from users
       where lower(username) not in (select uname from bans)
       order by coalesce(seen, 0) desc, id asc`
    )
    .all() as any[];

  const directory = rows.map((r) => ({
    id: r.id,
    username: r.username,
    name: r.name || r.username,
    av: Boolean(r.avatar),
    online: isUserOnline(r.id),
    seen: r.seen,
  }));
  res.json({ users: directory });
});

app.get('/api/rooms', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }

  const dmRoomsRows = db
    .prepare(
      `select distinct room from msgs
       where room like 'dm:%'
         and (room like ? or room like ?)`
    )
    .all(`dm:${u.id}:%`, `dm:%:${u.id}`) as { room: string }[];

  const customGroupRows = db
    .prepare(
      `select g.id, g.name, g.ts,
              (select count(*) from group_members gm2 where gm2.gid = g.id) as member_count
       from groups_tbl g
       join group_members gm on gm.gid = g.id
       where gm.uid = ?`
    )
    .all(u.id) as { id: string; name: string; ts: number; member_count: number }[];
  const customGroupMap = new Map(customGroupRows.map((g) => [g.id, g]));

  const roomIds = new Set<string>([
    'main',
    ...customGroupRows.map((g) => g.id),
    ...dmRoomsRows.map((r) => r.room),
  ]);
  // Also include any DM or group room that currently has an active call involving this user
  for (const [rId] of activeCalls.entries()) {
    if (canAccessRoom(u.id, rId)) roomIds.add(rId);
  }

  const deletedRows = db
    .prepare('select room, cleared_seq from deleted_chats where uid = ?')
    .all(u.id) as { room: string; cleared_seq: number }[];
  const clearedMap = new Map(deletedRows.map((d) => [d.room, Number(d.cleared_seq || 0)]));

  const lastMsgStmt = db.prepare('select seq, cid, name, text, ts, au, cl from msgs where room = ? and seq > ? order by seq desc limit 1');
  const totalUsersCount = (db.prepare('select count(*) as c from users').get() as { c: number }).c;

  const filteredRoomIds = Array.from(roomIds).filter((rId) => {
    if (rId === 'main' || rId.startsWith('grp:')) return true;
    const clearedSeq = clearedMap.get(rId);
    if (clearedSeq === undefined) return true;
    // Keep DM only if a brand-new message arrived after it was deleted, or an active call exists
    const newer = lastMsgStmt.get(rId, clearedSeq);
    return Boolean(newer || activeCalls.has(rId));
  });

  const rooms = filteredRoomIds.map((rId) => {
    const clearedSeq = clearedMap.get(rId) || 0;
    const last = lastMsgStmt.get(rId, clearedSeq) as any;
    let lastMsg: any = undefined;
    if (last) {
      let cl: any = undefined;
      if (last.cl) {
        try {
          cl = JSON.parse(last.cl);
        } catch {}
      }
      lastMsg = {
        text: last.text || '',
        ts: last.ts,
        name: last.name,
        cid: last.cid,
        au: Boolean(last.au),
        cl,
      };
    }

    if (rId === 'main') {
      return {
        id: 'main',
        type: 'group',
        isCustomGroup: false,
        name: GROUP_NAME,
        memberCount: totalUsersCount,
        lastMsg,
        activeCall: serializeCallState('main', u.id),
      };
    }

    if (rId.startsWith('grp:')) {
      const grp = customGroupMap.get(rId);
      return {
        id: rId,
        type: 'group',
        isCustomGroup: true,
        name: grp?.name || 'Group Chat',
        memberCount: grp?.member_count || 1,
        lastMsg,
        activeCall: serializeCallState(rId, u.id),
      };
    }

    const peerId = dmPeerId(u.id, rId);
    const peer = peerId
      ? (db.prepare('select id, username, name from users where id = ?').get(peerId) as { id: number; username: string; name: string | null } | undefined)
      : undefined;

    return {
      id: rId,
      type: 'dm',
      name: peer ? peer.name || peer.username : 'Direct Chat',
      peerId: peer?.id,
      peerUsername: peer?.username,
      peerOnline: peer ? isUserOnline(peer.id) : false,
      lastMsg,
      activeCall: serializeCallState(rId, u.id),
    };
  });

  rooms.sort((a, b) => {
    if (a.id === 'main') return -1;
    if (b.id === 'main') return 1;
    const aTs = a.lastMsg?.ts || customGroupMap.get(a.id)?.ts || 0;
    const bTs = b.lastMsg?.ts || customGroupMap.get(b.id)?.ts || 0;
    return bTs - aTs;
  });

  res.json({ rooms });
});

app.delete('/api/rooms/:room', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const room = String(req.params.room || '').slice(0, 64);
  if (!room || !canAccessRoom(u.id, room)) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }
  const maxRow = db.prepare('select coalesce(max(seq), 0) as m from msgs where room = ?').get(room) as { m: number };
  const clearedSeq = Number(maxRow?.m || 0);
  const now = Date.now();

  db.prepare('insert or replace into deleted_chats(uid, room, cleared_seq, ts) values(?, ?, ?, ?)').run(
    u.id,
    room,
    clearedSeq,
    now
  );

  if (room.startsWith('grp:')) {
    db.prepare('delete from group_members where gid = ? and uid = ?').run(room, u.id);
    const rem = db.prepare('select count(*) as c from group_members where gid = ?').get(room) as { c: number };
    if (rem.c === 0) {
      db.prepare('delete from groups_tbl where id = ?').run(room);
      const mids = (db.prepare('select mid from msgs where room = ?').all(room) as any[]).map((r) => r.mid);
      if (mids.length) deleteMessageIds(mids);
    }
  }

  res.json({ ok: true, clearedSeq });
});

app.post('/api/groups', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  if (!name) {
    res.status(400).json({ error: 'Group name is required' });
    return;
  }
  const rawMembers = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const memberSet = new Set<number>([u.id]);
  for (const idVal of rawMembers) {
    const n = Number(idVal);
    if (Number.isInteger(n) && n > 0) {
      const exists = db
        .prepare('select id from users where id = ? and lower(username) not in (select uname from bans)')
        .get(n);
      if (exists) memberSet.add(n);
    }
  }
  if (memberSet.size < 2) {
    res.status(400).json({ error: 'Select at least 1 other member for the group' });
    return;
  }

  const gid = `grp:${crypto.randomBytes(6).toString('hex')}`;
  const now = Date.now();
  db.prepare('insert into groups_tbl(id, name, creator_uid, ts) values(?, ?, ?, ?)').run(gid, name, u.id, now);
  const insertMem = db.prepare('insert or ignore into group_members(gid, uid, role, ts) values(?, ?, ?, ?)');
  for (const mUid of memberSet) {
    insertMem.run(gid, mUid, mUid === u.id ? 'admin' : 'member', now);
  }

  const creatorName = (u.name || u.username).slice(0, 20);
  const welcomeMid = crypto.randomBytes(6).toString('hex');
  const welcomeText = `${creatorName} created group "${name}"`;
  const seq = Number(
    db
      .prepare('insert into msgs(room, mid, cid, name, text, ts) values(?, ?, ?, ?, ?, ?)')
      .run(gid, welcomeMid, String(u.id), creatorName, welcomeText, now).lastInsertRowid
  );
  const msgObj = { mid: welcomeMid, room: gid, cid: String(u.id), name: creatorName, text: welcomeText, ts: now, seq };

  for (const mUid of memberSet) {
    io.to(`user:${mUid}`).emit('group_created', { id: gid, name, memberCount: memberSet.size });
  }
  emitToRoom(gid, 'msg', msgObj);

  res.json({ ok: true, group: { id: gid, name, memberCount: memberSet.size } });
});

app.get('/api/groups/:gid', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const gid = String(req.params.gid || '').slice(0, 64);
  if (!gid.startsWith('grp:') || !canAccessRoom(u.id, gid)) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }
  const grp = db.prepare('select id, name, creator_uid, ts from groups_tbl where id = ?').get(gid) as
    | { id: string; name: string; creator_uid: number; ts: number }
    | undefined;
  if (!grp) {
    res.status(404).json({ error: 'Group not found' });
    return;
  }
  const rows = db
    .prepare(
      `select u.id, u.username, u.name, gm.role
       from group_members gm
       join users u on u.id = gm.uid
       where gm.gid = ?
         and lower(u.username) not in (select uname from bans)
       order by case when gm.role = 'admin' then 0 else 1 end, u.id asc`
    )
    .all(gid) as any[];

  res.json({
    id: grp.id,
    name: grp.name,
    creatorUid: grp.creator_uid,
    ts: grp.ts,
    members: rows.map((r) => ({
      id: r.id,
      username: r.username,
      name: r.name || r.username,
      role: r.role === 'admin' ? 'admin' : 'member',
      online: isUserOnline(r.id),
    })),
  });
});

app.post('/api/groups/:gid/members', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const gid = String(req.params.gid || '').slice(0, 64);
  if (!gid.startsWith('grp:') || !canAccessRoom(u.id, gid)) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }
  const rawMembers = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const added: number[] = [];
  const now = Date.now();
  const insertMem = db.prepare('insert or ignore into group_members(gid, uid, role, ts) values(?, ?, ?, ?)');
  for (const idVal of rawMembers) {
    const n = Number(idVal);
    if (Number.isInteger(n) && n > 0) {
      const exists = db
        .prepare('select id from users where id = ? and lower(username) not in (select uname from bans)')
        .get(n);
      if (exists) {
        const info = insertMem.run(gid, n, 'member', now);
        if (info.changes > 0) added.push(n);
      }
    }
  }
  const grp = db.prepare('select name from groups_tbl where id = ?').get(gid) as { name: string } | undefined;
  const count = getGroupMemberIds(gid).length;
  for (const uidAdded of added) {
    io.to(`user:${uidAdded}`).emit('group_created', { id: gid, name: grp?.name || 'Group Chat', memberCount: count });
  }
  res.json({ ok: true, addedCount: added.length, memberCount: count });
});

app.get('/api/calls', authMiddleware, (req, res) => {
  const u: UserRow = (req as any).user;
  if (!isGateUnlocked(u.id)) {
    res.status(403).json({ error: 'locked' });
    return;
  }
  const rows = db
    .prepare(
      `select mid, room, cid, name, ts, cl from msgs
       where cl is not null
         and (
           room = 'main'
           or room like ?
           or room like ?
           or room in (select gid from group_members where uid = ?)
         )
       order by seq desc limit 80`
    )
    .all(`dm:${u.id}:%`, `dm:%:${u.id}`, u.id) as any[];

  const calls = rows
    .map((r) => {
      try {
        const cl = JSON.parse(r.cl);
        const peerId = dmPeerId(u.id, r.room) || undefined;
        return {
          mid: r.mid,
          room: r.room,
          roomName: roomDisplayName(r.room, u.id),
          peerId,
          cid: r.cid,
          callerName: r.name,
          ts: r.ts,
          cl,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  res.json({ calls });
});

// Voice message upload & streaming
app.post(
  '/api/voice',
  authMiddleware,
  express.raw({ type: '*/*', limit: MAX_AUDIO + 1024 }),
  (req, res) => {
    const u: UserRow = (req as any).user;
    if (!isGateUnlocked(u.id)) {
      res.status(403).json({ error: 'locked' });
      return;
    }
    const mime = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!mime.startsWith('audio/')) {
      res.status(400).json({ error: 'Invalid audio' });
      return;
    }
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || data.length === 0 || data.length > MAX_AUDIO) {
      res.status(413).json({ error: 'Voice message too long' });
      return;
    }
    const room = String(req.headers['x-room'] || 'main').slice(0, 64);
    if (!canAccessRoom(u.id, room)) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    const mid = String(req.headers['x-mid'] || '').slice(0, 64) || crypto.randomBytes(6).toString('hex');
    const rawDur = Number(req.headers['x-dur'] || 0);
    const dur = Number.isFinite(rawDur) ? Math.max(0, Math.min(Math.floor(rawDur), 600)) : 0;
    let wv = String(req.headers['x-wave'] || '');
    if (/^[0-9]{1,3}(,[0-9]{1,3}){0,79}$/.test(wv)) {
      wv = wv
        .split(',')
        .map((x) => String(Math.min(100, Number(x))))
        .join(',');
    } else {
      wv = '';
    }

    const dup = db.prepare('select seq from msgs where room = ? and mid = ?').get(room, mid) as { seq: number } | undefined;
    if (dup) {
      res.json({ ok: true, seq: dup.seq });
      return;
    }

    const cid = String(u.id);
    const name = (u.name || u.username).slice(0, 20);
    const ts = Date.now();

    const aid = Number(db.prepare('insert into audio(mime, data) values(?, ?)').run(mime, data).lastInsertRowid);
    const seq = Number(
      db
        .prepare('insert into msgs(room, mid, cid, name, text, ts, au, dur, wv) values(?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(room, mid, cid, name, '', ts, aid, dur, wv).lastInsertRowid
    );

    const msg: any = { mid, room, cid, name, text: '', ts, seq, au: aid, dur };
    if (wv) msg.wv = wv;

    emitToRoom(room, 'msg', msg);
    res.json({ ok: true, seq });
  }
);

app.get('/api/audio/:aid', (req, res) => {
  const tok = extractBearer(req) || String(req.query.t || '');
  const u = userByToken(tok);
  if (!u || !isGateUnlocked(u.id)) {
    res.status(403).end();
    return;
  }
  const aid = Number(req.params.aid);
  if (!Number.isInteger(aid)) {
    res.status(404).end();
    return;
  }
  const row = db.prepare('select mime, data from audio where id = ?').get(aid) as { mime: string; data: Buffer } | undefined;
  if (!row) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', row.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000');

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? parseInt(match[2], 10) : row.data.length - 1;
      if (start < row.data.length && end < row.data.length && start <= end) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${row.data.length}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.send(row.data.subarray(start, end + 1));
        return;
      }
    }
  }
  res.setHeader('Content-Length', String(row.data.length));
  res.send(row.data);
});

// Socket.IO Real-Time Messaging & WebRTC Signaling
function emitToRoom(room: string, event: string, payload: unknown, excludeSid?: string) {
  if (room === 'main') {
    if (excludeSid) {
      io.to('main').except(excludeSid).emit(event, payload);
    } else {
      io.to('main').emit(event, payload);
    }
    return;
  }
  if (room.startsWith('dm:')) {
    const [, a, b] = room.split(':');
    const targets = [`user:${a}`, `user:${b}`];
    if (excludeSid) {
      io.to(targets).except(excludeSid).emit(event, payload);
    } else {
      io.to(targets).emit(event, payload);
    }
    return;
  }
  if (room.startsWith('grp:')) {
    const memberIds = getGroupMemberIds(room);
    if (!memberIds.length) return;
    const targets = memberIds.map((uid) => `user:${uid}`);
    if (excludeSid) {
      io.to(targets).except(excludeSid).emit(event, payload);
    } else {
      io.to(targets).emit(event, payload);
    }
  }
}

function serializeCallState(room: string, viewerUid?: number) {
  const c = activeCalls.get(room);
  if (!c) return null;
  const parts = Array.from(c.parts)
    .map((sid) => activeSockets.get(sid))
    .filter((u): u is SocketUser => Boolean(u))
    .map((u) => ({ id: u.sid, cid: u.cid, name: u.name }));
  return {
    room: c.room,
    roomName: roomDisplayName(c.room, viewerUid),
    video: c.video,
    starter: c.starter,
    starter_cid: c.starter_cid,
    starter_name: c.starter_name,
    ringing: !c.connected,
    parts,
    startedAt: c.t0 || Date.now(),
  };
}

function pushCallState(room: string) {
  if (room === 'main') {
    io.to('main').emit('call_state', serializeCallState(room));
  } else if (room.startsWith('dm:')) {
    const [, a, b] = room.split(':');
    for (const uidStr of [a, b]) {
      io.to(`user:${uidStr}`).emit('call_state', serializeCallState(room, Number(uidStr)));
    }
  } else if (room.startsWith('grp:')) {
    const memberIds = getGroupMemberIds(room);
    const payload = serializeCallState(room);
    for (const mUid of memberIds) {
      io.to(`user:${mUid}`).emit('call_state', payload);
    }
  }
}

function fmtDur(s: number): string {
  const sec = Math.max(0, Math.floor(s));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const r = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function logCallToDb(c: CallRecord, reason: string) {
  try {
    const video = Boolean(c.video);
    let res: 'done' | 'declined' | 'missed' | 'cancel' = 'cancel';
    let dur = 0;
    if (c.connected) {
      res = 'done';
      dur = Math.max(0, Math.floor((Date.now() - (c.t0 || Date.now())) / 1000));
    } else if (reason === 'declined') {
      res = 'declined';
    } else if (reason === 'no_answer') {
      res = 'missed';
    }
    const kind = video ? 'video' : 'voice';
    const text = res === 'done' ? `${kind[0].toUpperCase() + kind.slice(1)} call · ${fmtDur(dur)}` : `Missed ${kind} call`;
    const cl = { v: video, r: res, d: dur };
    const ts = Date.now();
    const mid = crypto.randomBytes(6).toString('hex');
    const seq = Number(
      db
        .prepare('insert into msgs(room, mid, cid, name, text, ts, cl) values(?, ?, ?, ?, ?, ?, ?)')
        .run(c.room, mid, c.starter_cid, c.starter_name, text, ts, JSON.stringify(cl)).lastInsertRowid
    );
    const m = { mid, room: c.room, cid: c.starter_cid, name: c.starter_name, text, ts, seq, cl };
    emitToRoom(c.room, 'msg', m);
  } catch {
    // ignore
  }
}

function endCall(room: string, reason: string) {
  const c = activeCalls.get(room);
  if (!c) return;
  activeCalls.delete(room);
  if (c.timer) clearTimeout(c.timer);
  emitToRoom(room, 'call_ended', { room, reason });
  pushCallState(room);
  logCallToDb(c, reason);
}

function leaveCallForSid(sid: string) {
  for (const [room, c] of activeCalls.entries()) {
    if (!c.parts.has(sid)) continue;
    c.parts.delete(sid);
    emitToRoom(room, 'call_left', { room, sid });
    if (c.parts.size === 0 || (c.connected && c.parts.size <= 1) || (!c.connected && sid === c.starter)) {
      endCall(room, 'ended');
    } else {
      pushCallState(room);
    }
  }
}

function roomOnlineUsers(room: string) {
  const seen = new Set<string>();
  const out: { id: string; cid: string; name: string }[] = [];
  for (const u of activeSockets.values()) {
    if (u.rooms.has(room) && !seen.has(u.cid)) {
      seen.add(u.cid);
      out.push({ id: u.sid, cid: u.cid, name: u.name });
    }
  }
  return out;
}

function broadcastPresence() {
  const onlineIds = Array.from(new Set(Array.from(activeSockets.values()).map((u) => Number(u.cid))));
  io.emit('presence', { onlineIds });
}

io.on('connection', (socket: Socket) => {
  socket.on('join', (data: { token?: string; room?: string; last?: number; dv?: number } = {}) => {
    const user = userByToken(data.token);
    if (!user) {
      socket.emit('auth_error');
      return;
    }
    if (!isGateUnlocked(user.id)) {
      socket.emit('need_pass');
      return;
    }
    const room = String(data.room || 'main').slice(0, 64);
    if (!canAccessRoom(user.id, room)) {
      socket.emit('error_msg', { error: 'Cannot access room' });
      return;
    }

    const cid = String(user.id);
    const name = (user.name || user.username).slice(0, 20);
    db.prepare('update users set seen = ? where id = ?').run(Date.now(), user.id);

    const existing = activeSockets.get(socket.id);
    const isFirstConnect = !existing;
    const dupUser = Array.from(activeSockets.values()).some((v) => v.cid === cid && v.sid !== socket.id);

    const su: SocketUser = existing || {
      sid: socket.id,
      cid,
      uid: user.id,
      username: user.username,
      name,
      rooms: new Set<string>(),
    };
    su.name = name;
    su.rooms.add('main');
    su.rooms.add(room);
    activeSockets.set(socket.id, su);

    socket.join(`user:${user.id}`);
    socket.join('main');
    socket.join(room);

    const last = Number(data.last || 0) || 0;
    const dv = Number(data.dv || 0) || 0;
    const msgs = loadMessages(room, last, user.id);
    const delInfo = delSync(room, dv, last === 0);
    touchGate(user.id, true);

    // Check if there is any active call relevant to this user (room call or incoming DM call)
    let activeCall = serializeCallState(room, user.id);
    if (!activeCall) {
      for (const [cRoom, c] of activeCalls.entries()) {
        if (canAccessRoom(user.id, cRoom)) {
          activeCall = serializeCallState(cRoom, user.id);
          break;
        }
      }
    }

    socket.emit('joined', {
      id: socket.id,
      room,
      msgs,
      call: activeCall,
      rx: roomRxMap(room),
      dels: delInfo.dels,
      dv: delInfo.dv,
    });

    if (isFirstConnect && !dupUser && room === 'main') {
      socket.to('main').emit('system', { room: 'main', text: `${name} joined` });
    }
    io.to('main').emit('users', roomOnlineUsers('main'));
    broadcastPresence();
  });

  socket.on('sync', (data: { room?: string; last?: number; dv?: number } = {}, cb?: (res: any) => void) => {
    const su = activeSockets.get(socket.id);
    if (!su) {
      cb?.({ msgs: [], call: null, rejoin: true });
      return;
    }
    const room = String(data.room || 'main').slice(0, 64);
    if (!canAccessRoom(su.uid, room)) {
      cb?.({ msgs: [], call: null });
      return;
    }
    touchGate(su.uid);
    const last = Number(data.last || 0) || 0;
    const dv = Number(data.dv || 0) || 0;
    const msgs = loadMessages(room, last, su.uid);
    const delInfo = delSync(room, dv, last === 0);

    let activeCall = serializeCallState(room, su.uid);
    if (!activeCall) {
      for (const [cRoom] of activeCalls.entries()) {
        if (canAccessRoom(su.uid, cRoom)) {
          activeCall = serializeCallState(cRoom, su.uid);
          break;
        }
      }
    }

    cb?.({
      room,
      msgs,
      call: activeCall,
      rx: roomRxMap(room),
      dels: delInfo.dels,
      dv: delInfo.dv,
    });
  });

  socket.on('typing', (data: { room?: string; typing?: boolean } = {}) => {
    const su = activeSockets.get(socket.id);
    if (!su) return;
    const room = String(data.room || 'main').slice(0, 64);
    if (!canAccessRoom(su.uid, room)) return;
    emitToRoom(room, 'typing', { room, cid: su.cid, name: su.name, typing: Boolean(data.typing) }, socket.id);
  });

  socket.on('msg', (data: { room?: string; mid?: string; text?: string; reply?: any } = {}, cb?: (res: any) => void) => {
    const su = activeSockets.get(socket.id);
    const text = String(data.text || '').trim().slice(0, 2000);
    const room = String(data.room || 'main').slice(0, 64);
    if (!su || !text || !canAccessRoom(su.uid, room)) {
      cb?.({ ok: false });
      return;
    }
    const mid = String(data.mid || '').slice(0, 64) || crypto.randomBytes(6).toString('hex');
    const dup = db.prepare('select seq from msgs where room = ? and mid = ?').get(room, mid) as { seq: number } | undefined;
    if (dup) {
      cb?.({ ok: true, seq: dup.seq });
      return;
    }

    let replyJson: string | null = null;
    let replyObj: any = undefined;
    if (data.reply && typeof data.reply.mid === 'string') {
      replyObj = {
        mid: String(data.reply.mid).slice(0, 64),
        name: String(data.reply.name || '').slice(0, 30),
        text: String(data.reply.text || '').slice(0, 120),
      };
      replyJson = JSON.stringify(replyObj);
    }

    const ts = Date.now();
    const seq = Number(
      db
        .prepare('insert into msgs(room, mid, cid, name, text, ts, reply) values(?, ?, ?, ?, ?, ?, ?)')
        .run(room, mid, su.cid, su.name, text, ts, replyJson).lastInsertRowid
    );

    const m: any = { mid, room, cid: su.cid, name: su.name, text, ts, seq };
    if (replyObj) m.reply = replyObj;

    emitToRoom(room, 'msg', m);
    cb?.({ ok: true, seq });

    const urlMatch = text.match(/https?:\/\/[^\s<]+/i);
    if (urlMatch) {
      getLinkPreview(urlMatch[0])
        .then((pv) => {
          if (!pv) return;
          db.prepare('update msgs set pv = ? where seq = ?').run(JSON.stringify(pv), seq);
          emitToRoom(room, 'preview', { room, mid, pv });
        })
        .catch(() => {});
    }
  });

  socket.on('del', (data: { room?: string; mid?: string } = {}, cb?: (res: any) => void) => {
    const su = activeSockets.get(socket.id);
    const mid = String(data.mid || '').slice(0, 64);
    const room = String(data.room || 'main').slice(0, 64);
    if (!su || !mid) {
      cb?.({ ok: false });
      return;
    }
    const r = db.prepare('select seq, cid, au, room from msgs where room = ? and mid = ?').get(room, mid) as
      | { seq: number; cid: string; au: number | null; room: string }
      | undefined;
    if (!r || r.cid !== su.cid) {
      cb?.({ ok: false });
      return;
    }
    db.prepare('delete from msgs where seq = ?').run(r.seq);
    if (r.au) db.prepare('delete from audio where id = ?').run(r.au);
    db.prepare('delete from reactions where mid = ?').run(mid);
    db.prepare('insert into dels(mid, room) values(?, ?)').run(mid, r.room);
    emitToRoom(r.room, 'del', { room: r.room, mid });
    cb?.({ ok: true });
  });

  socket.on('react', (data: { room?: string; mid?: string; emoji?: string } = {}, cb?: (res: any) => void) => {
    const su = activeSockets.get(socket.id);
    const mid = String(data.mid || '').slice(0, 64);
    const em = String(data.emoji || '').trim();
    if (!su || !mid || !em || em.length > 16 || /[A-Za-z0-9\s<>&"']/.test(em)) {
      cb?.({ ok: false });
      return;
    }
    const msgRow = db.prepare('select room from msgs where mid = ?').get(mid) as { room: string } | undefined;
    if (!msgRow || !canAccessRoom(su.uid, msgRow.room)) {
      cb?.({ ok: false });
      return;
    }
    const cur = db.prepare('select emoji from reactions where mid = ? and uid = ?').get(mid, su.uid) as { emoji: string } | undefined;
    if (cur && cur.emoji === em) {
      db.prepare('delete from reactions where mid = ? and uid = ?').run(mid, su.uid);
    } else {
      db.prepare('insert or replace into reactions(mid, uid, emoji, ts) values(?, ?, ?, ?)').run(mid, su.uid, em, Date.now());
    }
    const rows = db
      .prepare(
        `select r.uid, r.emoji, coalesce(nullif(u.name, ''), u.username) as n
         from reactions r join users u on u.id = r.uid
         where r.mid = ? order by r.ts asc`
      )
      .all(mid) as any[];
    const rx = rows.map((x) => [String(x.uid), x.emoji, x.n]);
    emitToRoom(msgRow.room, 'rx', { room: msgRow.room, mid, rx });
    cb?.({ ok: true });
  });

  socket.on('call_start', (data: { room?: string; video?: boolean } = {}, cb?: (res: any) => void) => {
    const su = activeSockets.get(socket.id);
    if (!su) {
      cb?.({ err: 'nouser' });
      return;
    }
    const room = String(data.room || 'main').slice(0, 64);
    if (!canAccessRoom(su.uid, room)) {
      cb?.({ err: 'forbidden' });
      return;
    }
    if (activeCalls.has(room)) {
      cb?.({ err: 'busy' });
      return;
    }
    const c: CallRecord = {
      room,
      video: Boolean(data.video),
      starter: socket.id,
      starter_cid: su.cid,
      starter_name: su.name,
      parts: new Set([socket.id]),
      declined: new Set(),
      connected: false,
      t0: 0,
    };
    c.timer = setTimeout(() => {
      if (activeCalls.get(room) === c && !c.connected) {
        endCall(room, 'no_answer');
      }
    }, 45_000);
    activeCalls.set(room, c);

    pushCallState(room);
    emitToRoom(
      room,
      'call_incoming',
      {
        room,
        roomName: roomDisplayName(room, su.uid),
        from: su.name,
        fromCid: su.cid,
        video: c.video,
      },
      socket.id
    );
    cb?.({ ok: true });
  });

  socket.on('call_accept', (data: { room?: string } = {}) => {
    const su = activeSockets.get(socket.id);
    if (!su) return;
    const room = String(data.room || 'main').slice(0, 64);
    const c = activeCalls.get(room);
    if (!c || !canAccessRoom(su.uid, room)) return;
    const others = Array.from(c.parts).filter((s) => s !== socket.id);
    c.parts.add(socket.id);
    if (!c.connected) {
      c.connected = true;
      c.t0 = Date.now();
      if (c.timer) clearTimeout(c.timer);
    }
    socket.emit('call_peers', { room, peers: others });
    pushCallState(room);
  });

  socket.on('call_decline', (data: { room?: string } = {}) => {
    const su = activeSockets.get(socket.id);
    if (!su) return;
    const room = String(data.room || 'main').slice(0, 64);
    const c = activeCalls.get(room);
    if (!c || !canAccessRoom(su.uid, room)) return;
    c.declined.add(socket.id);
    if (!c.connected) {
      if (room.startsWith('dm:')) {
        endCall(room, 'declined');
        return;
      }
      const invitees = new Set(
        Array.from(activeSockets.values())
          .filter((x) => !c.parts.has(x.sid) && (room.startsWith('grp:') ? canAccessRoom(x.uid, room) : x.rooms.has(room)))
          .map((x) => x.sid)
      );
      const allDeclined = Array.from(invitees).every((sid) => c.declined.has(sid));
      if (allDeclined) {
        endCall(room, 'declined');
      }
    }
  });

  socket.on('call_leave', () => {
    leaveCallForSid(socket.id);
  });

  socket.on('signal', (data: { to?: string; data?: any } = {}) => {
    const su = activeSockets.get(socket.id);
    const target = data.to ? activeSockets.get(data.to) : undefined;
    if (!su || !target) return;
    io.to(target.sid).emit('signal', { from: socket.id, data: data.data });
  });

  socket.on('disconnect', () => {
    leaveCallForSid(socket.id);
    const su = activeSockets.get(socket.id);
    activeSockets.delete(socket.id);
    if (!su) return;
    try {
      db.prepare('update users set seen = ? where id = ?').run(Date.now(), su.uid);
    } catch {}
    touchGate(su.uid, true);
    const stillConnected = Array.from(activeSockets.values()).some((v) => v.cid === su.cid);
    if (!stillConnected) {
      io.to('main').emit('system', { room: 'main', text: `${su.name} left` });
    }
    io.to('main').emit('users', roomOnlineUsers('main'));
    broadcastPresence();
  });
});

// Admin Console APIs (with env override OR atomic first-run password claim)
function getStoredAdminHash(): string | null {
  const row = db.prepare("select v from meta where k = 'admin_pw_hash'").get() as { v: string } | undefined;
  return row?.v || null;
}

function getAdminSigningKey(): string | null {
  if (ENV_ADMIN_PASS) return `${ENV_ADMIN_PASS}|${SERVER_SECRET}`;
  const stored = getStoredAdminHash();
  if (stored) return `${stored}|${SERVER_SECRET}`;
  return null;
}

function signAdminToken(expSec: number): string | null {
  const key = getAdminSigningKey();
  if (!key) return null;
  const sig = crypto.createHmac('sha256', key).update(String(expSec)).digest('hex');
  return `${expSec}.${sig}`;
}

function extractAdminCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === 'voxa_adm') {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || xfProto === 'https';
}

function setAdminCookie(req: Request, res: Response, token: string): void {
  const maxAge = 8 * 3600;
  const encoded = encodeURIComponent(token);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `voxa_adm=${encoded}; Path=/admin; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader('Set-Cookie', `voxa_adm=${encoded}; Path=/admin; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`);
  }
}

function clearAdminCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      'voxa_adm=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
    );
  } else {
    res.setHeader('Set-Cookie', 'voxa_adm=; Path=/admin; Max-Age=0; HttpOnly; SameSite=Lax');
  }
}

function isSafeAdminMutation(req: Request, usedCookieOnly: boolean): boolean {
  if (!usedCookieOnly || req.method === 'GET' || req.method === 'HEAD') return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function verifyAdminRequest(req: Request): boolean {
  const key = getAdminSigningKey();
  if (!key) return false;
  const bearer = extractBearer(req);
  const cookieTok = extractAdminCookie(req);
  const tok = bearer || cookieTok;
  if (!tok) return false;
  if (!isSafeAdminMutation(req, !bearer && Boolean(cookieTok))) return false;
  const [expStr, sig] = tok.split('.', 2);
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now() / 1000 || !sig) return false;
  const expected = crypto.createHmac('sha256', key).update(String(exp)).digest('hex');
  return safeEqual(sig, expected);
}

function deleteMessageIds(mids: string[]): number {
  const clean = mids.filter(Boolean);
  if (!clean.length) return 0;
  let count = 0;
  for (const mid of clean) {
    const r = db.prepare('select room, au from msgs where mid = ?').get(mid) as { room: string; au: number | null } | undefined;
    if (!r) continue;
    db.prepare('delete from msgs where mid = ?').run(mid);
    if (r.au) db.prepare('delete from audio where id = ?').run(r.au);
    db.prepare('delete from reactions where mid = ?').run(mid);
    db.prepare('insert into dels(mid, room) values(?, ?)').run(mid, r.room);
    emitToRoom(r.room, 'del', { room: r.room, mid });
    count++;
  }
  return count;
}

app.get(['/admin', '/admin/*', '/admin-login', '/admin.html'], (req, res, next) => {
  if (req.path.startsWith('/admin/api/')) {
    next();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderAdminHtml(GROUP_NAME));
});

app.get('/admin/api/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const envConfigured = Boolean(ENV_ADMIN_PASS);
  const claimed = envConfigured || Boolean(getStoredAdminHash());
  res.json({
    envConfigured,
    claimed,
    authenticated: verifyAdminRequest(req),
  });
});

app.post('/admin/api/claim', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (ENV_ADMIN_PASS || getStoredAdminHash()) {
    res.status(409).json({ error: 'Admin password already configured' });
    return;
  }
  const p = String(req.body?.password || '');
  if (p.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  const hash = hashPassword(p);
  const inserted = db.prepare("insert or ignore into meta(k, v) values('admin_pw_hash', ?)").run(hash);
  if (inserted.changes === 0) {
    res.status(409).json({ error: 'Admin password already configured' });
    return;
  }
  const token = signAdminToken(Math.floor(Date.now() / 1000) + 8 * 3600);
  if (token) setAdminCookie(req, res, token);
  res.json({ ok: true, token });
});

app.post('/admin/api/login', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = clientIp(req);
  if (isBlocked('adm:' + ip, 5, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    return;
  }
  const p = String(req.body?.password || '');
  let valid = false;
  if (ENV_ADMIN_PASS) {
    valid = safeEqual(p, ENV_ADMIN_PASS);
  } else {
    const stored = getStoredAdminHash();
    if (!stored) {
      res.status(400).json({ error: 'Admin password not yet claimed' });
      return;
    }
    valid = verifyPassword(p, stored);
  }
  if (!valid) {
    recordHit('adm:' + ip);
    res.status(401).json({ error: 'Wrong admin password' });
    return;
  }
  const token = signAdminToken(Math.floor(Date.now() / 1000) + 8 * 3600);
  if (token) setAdminCookie(req, res, token);
  res.json({ ok: true, token });
});

app.post('/admin/api/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  clearAdminCookie(req, res);
  res.json({ ok: true });
});

app.get('/admin/api/data', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyAdminRequest(req)) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  const nMsgs = (db.prepare('select count(*) as c from msgs').get() as any).c;
  const nVoice = (db.prepare('select count(*) as c from msgs where au is not null and au > 0').get() as any).c;
  const nUsers = (db.prepare('select count(*) as c from users').get() as any).c;
  const us = db
    .prepare(
      `select u.id, u.username, u.name, u.ts, u.seen,
       (select count(*) from msgs m where m.cid = cast(u.id as text)) as n,
       exists(select 1 from bans b where b.uname = lower(u.username)) as banned
       from users u order by coalesce(u.seen, 0) desc, u.id desc limit 1000`
    )
    .all() as any[];
  const bn = db
    .prepare(
      `select b.uname, b.name, b.ts, u.id as uid, u.username
       from bans b left join users u on lower(u.username) = b.uname
       order by b.ts desc`
    )
    .all() as any[];
  const ms = db
    .prepare('select mid, room, cid, name, text, ts, au from msgs order by seq desc limit 150')
    .all() as any[];

  let dbSize = 0;
  try {
    dbSize = fs.statSync(DB_PATH).size;
  } catch {}

  const onlineCids = new Set(Array.from(activeSockets.values()).map((u) => u.cid));

  res.json({
    group: GROUP_NAME,
    now: Date.now(),
    online: onlineCids.size,
    users_total: nUsers,
    msgs_total: nMsgs,
    voice_total: nVoice,
    db_mb: Number((dbSize / 1048576).toFixed(2)),
    banned_total: bn.length,
    users: us.map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name || u.username,
      ts: u.ts,
      seen: u.seen,
      msgs: u.n,
      banned: Boolean(u.banned),
      online: onlineCids.has(String(u.id)),
    })),
    bans: bn.map((b) => ({
      uname: b.username || b.uname,
      name: b.name,
      ts: b.ts,
      uid: b.uid,
    })),
    msgs: ms.map((m) => ({
      mid: m.mid,
      room: m.room,
      cid: m.cid,
      name: m.name,
      text: m.text,
      ts: m.ts,
      voice: Boolean(m.au),
    })),
  });
});

app.post('/admin/api/ban', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyAdminRequest(req)) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  const uname = String(req.body?.username || '').trim().replace(/\s+/g, ' ');
  const delMsgs = Boolean(req.body?.delete_msgs);
  if (!/^[A-Za-z0-9_. ]{3,20}$/.test(uname)) {
    res.status(400).json({ error: 'Invalid username' });
    return;
  }
  const key = uname.toLowerCase();
  const u = db.prepare('select id, username, name from users where lower(username) = ?').get(key) as
    | { id: number; username: string; name: string | null }
    | undefined;
  db.prepare('insert or replace into bans(uname, uid, name, ts) values(?, ?, ?, ?)').run(
    key,
    u ? u.id : null,
    u ? u.name || u.username : uname,
    Date.now()
  );
  let deleted = 0;
  if (u) {
    db.prepare('delete from sess where uid = ?').run(u.id);
    const sids = Array.from(activeSockets.values())
      .filter((x) => x.uid === u.id)
      .map((x) => x.sid);
    for (const sid of sids) {
      leaveCallForSid(sid);
      activeSockets.delete(sid);
      io.to(sid).emit('banned');
    }
    if (sids.length) {
      io.to('main').emit('users', roomOnlineUsers('main'));
      broadcastPresence();
    }
    if (delMsgs) {
      const mids = (db.prepare('select mid from msgs where cid = ?').all(String(u.id)) as any[]).map((r) => r.mid);
      deleted = deleteMessageIds(mids);
    }
  }
  res.json({ ok: true, deleted, existing: Boolean(u) });
});

app.post('/admin/api/unban', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyAdminRequest(req)) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  const key = String(req.body?.username || '').trim().replace(/\s+/g, ' ').toLowerCase();
  db.prepare('delete from bans where uname = ?').run(key);
  res.json({ ok: true });
});

app.post('/admin/api/delete_msg', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyAdminRequest(req)) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  const mid = String(req.body?.mid || '').slice(0, 64);
  res.json({ ok: true, deleted: deleteMessageIds([mid]) });
});

app.post('/admin/api/clear_msgs', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyAdminRequest(req)) {
    res.status(401).json({ error: 'auth' });
    return;
  }
  if (req.body?.confirm !== 'DELETE') {
    res.status(400).json({ error: 'Not confirmed' });
    return;
  }
  const mids = (db.prepare('select mid from msgs').all() as any[]).map((r) => r.mid);
  res.json({ ok: true, deleted: deleteMessageIds(mids) });
});

// Vite dev middleware or production static files
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Voxa server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
