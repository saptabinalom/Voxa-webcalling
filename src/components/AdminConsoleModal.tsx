import React, { useEffect, useState } from 'react';
import {
  Ban,
  Lock,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { AdminDashboardData, AdminUserRow } from '../types';
import { apiRequest, formatRelativeTime } from '../utils/api';
import { Avatar } from './Avatar';

interface AdminConsoleModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function AdminConsoleModal({ open, onClose, onToast }: AdminConsoleModalProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [claimed, setClaimed] = useState(true);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [tab, setTab] = useState<'overview' | 'users' | 'bans' | 'msgs'>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'on' | 'off'>('all');
  const [banInput, setBanInput] = useState('');
  const [banTarget, setBanTarget] = useState<AdminUserRow | null>(null);
  const [banDeleteMsgs, setBanDeleteMsgs] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearText, setClearText] = useState('');

  async function checkStatus() {
    setStatusLoading(true);
    try {
      const s = await apiRequest<{ envConfigured: boolean; claimed: boolean; authenticated: boolean }>(
        '/admin/api/status',
        { method: 'GET', token: adminToken }
      );
      setClaimed(s.claimed);
      if (s.authenticated && adminToken) {
        await fetchDashboard(adminToken);
      }
    } catch {
      // ignore
    } finally {
      setStatusLoading(false);
    }
  }

  async function fetchDashboard(tok = adminToken) {
    if (!tok) return;
    try {
      const d = await apiRequest<AdminDashboardData>('/admin/api/data', {
        method: 'GET',
        token: tok,
      });
      setData(d);
    } catch (err: any) {
      if (err.status === 401) {
        setAdminToken(null);
        setData(null);
      } else {
        onToast(err.message);
      }
    }
  }

  useEffect(() => {
    if (open) {
      checkStatus();
    }
  }, [open]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const endpoint = claimed ? '/admin/api/login' : '/admin/api/claim';
      const res = await apiRequest<{ ok: boolean; token: string }>(endpoint, {
        body: { password },
      });
      setAdminToken(res.token);
      setPassword('');
      setClaimed(true);
      await fetchDashboard(res.token);
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleBanUser(username: string, deleteMsgs: boolean) {
    if (!adminToken) return;
    try {
      await apiRequest('/admin/api/ban', {
        token: adminToken,
        body: { username, delete_msgs: deleteMsgs },
      });
      onToast(`@${username} banned`);
      setBanTarget(null);
      setBanDeleteMsgs(false);
      setBanInput('');
      await fetchDashboard();
    } catch (err: any) {
      onToast(err.message);
    }
  }

  async function handleUnbanUser(username: string) {
    if (!adminToken) return;
    try {
      await apiRequest('/admin/api/unban', {
        token: adminToken,
        body: { username },
      });
      onToast(`@${username} unbanned`);
      await fetchDashboard();
    } catch (err: any) {
      onToast(err.message);
    }
  }

  async function handleDeleteMsg(mid: string) {
    if (!adminToken) return;
    try {
      await apiRequest('/admin/api/delete_msg', {
        token: adminToken,
        body: { mid },
      });
      onToast('Message deleted');
      await fetchDashboard();
    } catch (err: any) {
      onToast(err.message);
    }
  }

  async function handleClearAll() {
    if (!adminToken || clearText !== 'DELETE') return;
    try {
      const r = await apiRequest<{ deleted: number }>('/admin/api/clear_msgs', {
        token: adminToken,
        body: { confirm: 'DELETE' },
      });
      onToast(`${r.deleted} messages deleted`);
      setClearConfirmOpen(false);
      setClearText('');
      await fetchDashboard();
    } catch (err: any) {
      onToast(err.message);
    }
  }

  if (!open) return null;

  const filteredUsers = (data?.users || []).filter((u) => {
    const matchesFilter =
      userFilter === 'all' || (userFilter === 'on' ? u.online : !u.online);
    const q = userSearch.trim().toLowerCase();
    const matchesQuery =
      !q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
    return matchesFilter && matchesQuery;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#100d1b] border border-violet-200 dark:border-violet-400/20 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-violet-200/70 dark:border-violet-400/15">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc] flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base">Admin Console</h2>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc]">
                {data ? `${data.group} · Workspace moderation` : 'Protected administration panel'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <button
                type="button"
                onClick={() => fetchDashboard()}
                aria-label="Refresh admin data"
                className="w-9 h-9 rounded-lg hover:bg-violet-50 dark:hover:bg-white/10 flex items-center justify-center"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close admin console"
              className="w-9 h-9 rounded-lg hover:bg-violet-50 dark:hover:bg-white/10 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {statusLoading ? (
            <div className="py-12 text-center text-sm text-slate-500">Checking admin status...</div>
          ) : !adminToken || !data ? (
            <form onSubmit={handleAuthSubmit} className="max-w-sm mx-auto py-8 space-y-4">
              <div className="text-center space-y-1">
                <h3 className="font-display text-lg font-bold">
                  {claimed ? 'Enter Admin Password' : 'Claim First-Run Admin Password'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#9c92bc]">
                  {claimed
                    ? 'Authenticate to manage users, bans, and messages.'
                    : 'No admin password is set yet. Choose a password (6+ chars) to claim admin access.'}
                </p>
              </div>
              <label className="flex items-center gap-3 px-4 h-11 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20 focus-within:border-[#8b5cf6]">
                <Lock className="w-4 h-4 text-slate-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={claimed ? 'Admin password' : 'Create admin password'}
                  required
                  className="w-full bg-transparent outline-none text-sm"
                />
              </label>
              {authError && <p className="text-xs text-rose-500">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white font-semibold text-sm disabled:opacity-50"
              >
                {authBusy ? 'Verifying...' : claimed ? 'Unlock Console' : 'Claim Admin Access'}
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Tabs */}
              <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-violet-50 dark:bg-[#181329]">
                {(
                  [
                    { id: 'overview', label: 'Overview' },
                    { id: 'users', label: `Users (${data.users_total})` },
                    { id: 'bans', label: `Banned (${data.banned_total})` },
                    { id: 'msgs', label: `Messages (${data.msgs_total})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                      tab === t.id
                        ? 'bg-white dark:bg-[#7c3aed] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-[#9c92bc] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === 'overview' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: 'Online now', val: data.online },
                    { label: 'Total users', val: data.users_total },
                    { label: 'Banned', val: data.banned_total },
                    { label: 'Messages', val: data.msgs_total },
                    { label: 'Voice notes', val: data.voice_total },
                    { label: 'Database (MB)', val: data.db_mb },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="p-4 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200/70 dark:border-violet-400/15"
                    >
                      <div className="font-display text-2xl font-bold tabular-nums">{s.val}</div>
                      <div className="text-xs text-slate-500 dark:text-[#9c92bc] mt-0.5">{s.label}</div>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'users' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <label className="flex-1 min-w-[200px] flex items-center gap-2 px-3 h-10 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20">
                      <Search className="w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search name or username"
                        className="w-full bg-transparent outline-none text-sm"
                      />
                    </label>
                    <div className="flex gap-1 p-1 rounded-xl bg-violet-50 dark:bg-[#181329]">
                      {(['all', 'on', 'off'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setUserFilter(f)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                            userFilter === f
                              ? 'bg-white dark:bg-[#7c3aed] text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-[#9c92bc]'
                          }`}
                        >
                          {f === 'all' ? 'All' : f === 'on' ? 'Online' : 'Offline'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-violet-100 dark:divide-white/10">
                    {filteredUsers.map((u) => (
                      <div key={u.id} className="py-3 flex items-center gap-3">
                        <Avatar uid={u.id} name={u.name} online={u.online && !u.banned} size="md" />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm truncate">
                            {u.name}{' '}
                            <span className="font-normal text-xs text-slate-500 dark:text-[#9c92bc]">
                              @{u.username} · {u.msgs} msgs ·{' '}
                              {u.banned ? 'Banned' : u.online ? 'Online' : `Seen ${formatRelativeTime(u.seen, data.now)}`}
                            </span>
                          </div>
                        </div>
                        {u.banned ? (
                          <button
                            type="button"
                            onClick={() => handleUnbanUser(u.username)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc] hover:bg-[#7c3aed]/25"
                          >
                            Unban
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setBanTarget(u)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
                          >
                            Ban
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'bans' && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <label className="flex-1 flex items-center gap-2 px-3 h-10 rounded-xl bg-[#f7f6fb] dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20">
                      <Ban className="w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        value={banInput}
                        onChange={(e) => setBanInput(e.target.value)}
                        placeholder="Ban username directly"
                        maxLength={20}
                        className="w-full bg-transparent outline-none text-sm"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => banInput.trim() && handleBanUser(banInput.trim(), false)}
                      className="px-4 h-10 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                    >
                      Ban
                    </button>
                  </div>
                  <div className="divide-y divide-violet-100 dark:divide-white/10">
                    {data.bans.length === 0 ? (
                      <div className="py-8 text-center text-sm text-slate-500">Ban list is empty.</div>
                    ) : (
                      data.bans.map((b) => (
                        <div key={b.uname} className="py-3 flex items-center gap-3">
                          <Avatar uid={b.uid} name={b.name || b.uname} size="md" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold truncate">{b.name || b.uname}</div>
                            <div className="text-xs text-slate-500">@{b.uname}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUnbanUser(b.uname)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]"
                          >
                            Unban
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {tab === 'msgs' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">Latest 150 messages across all rooms</span>
                    <button
                      type="button"
                      onClick={() => setClearConfirmOpen(true)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
                    >
                      Delete all messages
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-white/10">
                    {data.msgs.map((m) => (
                      <div key={m.mid} className="py-3 flex items-start gap-3">
                        <Avatar uid={m.cid} name={m.name} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold">
                            {m.name}{' '}
                            <span className="font-normal text-slate-500">
                              · {m.room} · {formatRelativeTime(m.ts, data.now)}
                            </span>
                          </div>
                          <p className="text-sm mt-0.5 break-words">{m.voice ? 'Voice message' : m.text}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteMsg(m.mid)}
                          aria-label="Delete message"
                          className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Ban Confirmation Dialog */}
      {banTarget && (
        <div className="fixed inset-0 z-60 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#202c33] p-5 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base">Ban {banTarget.name}?</h3>
            <p className="text-xs text-slate-500 dark:text-[#8696a0]">
              @{banTarget.username} will be disconnected immediately and blocked from logging in until unbanned.
            </p>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={banDeleteMsgs}
                onChange={(e) => setBanDeleteMsgs(e.target.checked)}
                className="accent-rose-600"
              />
              <span>Also delete all their messages</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="flex-1 h-10 rounded-xl bg-slate-100 dark:bg-[#111b21] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleBanUser(banTarget.username, banDeleteMsgs)}
                className="flex-1 h-10 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Ban user
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation Dialog */}
      {clearConfirmOpen && (
        <div className="fixed inset-0 z-60 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#202c33] p-5 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base">Delete all messages?</h3>
            <p className="text-xs text-slate-500 dark:text-[#8696a0]">
              Type DELETE to permanently erase all messages across every room.
            </p>
            <input
              type="text"
              value={clearText}
              onChange={(e) => setClearText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#111b21] border border-slate-200 dark:border-white/10 text-sm outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setClearConfirmOpen(false);
                  setClearText('');
                }}
                className="flex-1 h-10 rounded-xl bg-slate-100 dark:bg-[#111b21] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearText !== 'DELETE'}
                onClick={handleClearAll}
                className="flex-1 h-10 rounded-xl bg-rose-600 text-white text-xs font-semibold disabled:opacity-40"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
