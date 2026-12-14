import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Search, UserPlus, Users, X } from 'lucide-react';
import { DirectoryUser } from '../types';
import { apiRequest, makeDmRoomId } from '../utils/api';
import { Avatar } from './Avatar';

export type NewChatModalMode = 'chat' | 'group' | 'add_members';

interface NewChatGroupModalProps {
  open: boolean;
  initialMode: NewChatModalMode;
  token: string;
  myId: number;
  directory: DirectoryUser[];
  onlineIds: Set<number>;
  targetGroupId?: string;
  targetGroupName?: string;
  existingMemberIds?: number[];
  onClose: () => void;
  onStartDm: (dmRoomId: string) => void;
  onGroupCreated: (groupId: string) => void;
  onMembersAdded?: (groupId: string) => void;
  onToast: (msg: string) => void;
}

export function NewChatGroupModal({
  open,
  initialMode,
  token,
  myId,
  directory,
  onlineIds,
  targetGroupId,
  targetGroupName,
  existingMemberIds = [],
  onClose,
  onStartDm,
  onGroupCreated,
  onMembersAdded,
  onToast,
}: NewChatGroupModalProps) {
  const [mode, setMode] = useState<NewChatModalMode>(initialMode);
  const [search, setSearch] = useState('');
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setSearch('');
      setGroupName('');
      setSelectedIds([]);
      setErrorMsg('');
      setBusy(false);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const existingSet = new Set(existingMemberIds);
  const q = search.trim().toLowerCase();
  const candidates = directory.filter((u) => {
    if (u.id === myId) return false;
    if (mode === 'add_members' && existingSet.has(u.id)) return false;
    if (!q) return true;
    return u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
  });

  function toggleMember(uid: number) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleSubmitGroup(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (mode === 'group') {
      const clean = groupName.trim();
      if (clean.length < 2) {
        setErrorMsg('Enter a group name (at least 2 characters)');
        return;
      }
      setBusy(true);
      try {
        const res = await apiRequest<{ group: { id: string } }>('/api/groups', {
          token,
          body: { name: clean, memberIds: selectedIds },
        });
        onGroupCreated(res.group.id);
        onClose();
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not create group');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'add_members' && targetGroupId) {
      if (selectedIds.length === 0) {
        setErrorMsg('Select at least one person to add');
        return;
      }
      setBusy(true);
      try {
        await apiRequest(`/api/groups/${encodeURIComponent(targetGroupId)}/members`, {
          token,
          body: { memberIds: selectedIds },
        });
        onToast(`Added ${selectedIds.length} member${selectedIds.length > 1 ? 's' : ''}`);
        onMembersAdded?.(targetGroupId);
        onClose();
      } catch (err: any) {
        setErrorMsg(err.message || 'Could not add members');
      } finally {
        setBusy(false);
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[85dvh] rounded-3xl bg-white dark:bg-[#100d1b] border border-violet-200 dark:border-violet-400/20 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-violet-200/70 dark:border-violet-400/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'group' && initialMode === 'chat' && (
              <button
                type="button"
                onClick={() => {
                  setMode('chat');
                  setErrorMsg('');
                }}
                aria-label="Back to new chat"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-violet-50 dark:hover:bg-white/10"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold truncate">
                {mode === 'chat'
                  ? 'New Chat'
                  : mode === 'group'
                  ? 'New Group'
                  : `Add to ${targetGroupName || 'Group'}`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9c92bc]">
                {mode === 'chat'
                  ? 'Pick a person for 1-on-1 chat or start a group'
                  : mode === 'group'
                  ? `${selectedIds.length} member${selectedIds.length === 1 ? '' : 's'} selected`
                  : 'Select contacts to add'}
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

        {/* Form / Search */}
        <form onSubmit={handleSubmitGroup} className="flex-1 flex flex-col min-h-0">
          {mode === 'group' && (
            <div className="px-5 pt-4 pb-2 space-y-3 shrink-0">
              <label className="flex items-center gap-3 px-3.5 h-11 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] border border-violet-200/70 dark:border-violet-400/15 focus-within:border-[#8b5cf6]">
                <Users className="w-4 h-4 text-[#7c3aed] dark:text-[#c084fc] shrink-0" />
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group subject (e.g. Weekend Trip)"
                  maxLength={40}
                  autoFocus
                  className="w-full bg-transparent outline-none text-sm"
                />
              </label>

              {selectedIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedIds.map((uid) => {
                    const user = directory.find((u) => u.id === uid);
                    if (!user) return null;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => toggleMember(uid)}
                        className="inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1 rounded-full bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc] text-xs font-semibold hover:bg-[#7c3aed]/25"
                      >
                        <span className="truncate max-w-[110px]">{user.name}</span>
                        <X className="w-3 h-3" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="px-5 py-3 border-b border-violet-100 dark:border-white/[0.06] shrink-0">
            <label className="flex items-center gap-2.5 px-3.5 h-10 rounded-xl bg-[#f5f3fa] dark:bg-[#161224] text-slate-500 dark:text-[#9c92bc]">
              <Search className="w-4 h-4 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts by name or @username"
                className="w-full bg-transparent outline-none text-sm text-[#141122] dark:text-[#f5f3ff]"
              />
            </label>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-violet-100/60 dark:divide-white/[0.04]">
            {mode === 'chat' && (
              <button
                type="button"
                onClick={() => setMode('group')}
                className="w-full px-5 py-3.5 flex items-center gap-3 text-left hover:bg-violet-50/70 dark:hover:bg-[#161224] transition-colors"
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9333ea] text-white flex items-center justify-center shrink-0 shadow-sm shadow-violet-600/25">
                  <Users className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-[#7c3aed] dark:text-[#c084fc]">
                    New group
                  </div>
                  <div className="text-xs text-slate-500 dark:text-[#9c92bc]">
                    Create a group chat with multiple people
                  </div>
                </div>
              </button>
            )}

            {candidates.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-[#9c92bc]">
                {directory.length <= 1
                  ? 'No other people have signed up yet.'
                  : 'No contacts match your search.'}
              </div>
            ) : (
              candidates.map((u) => {
                const isOnline = onlineIds.has(u.id);
                const isSelected = selectedIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      if (mode === 'chat') {
                        onStartDm(makeDmRoomId(myId, u.id));
                        onClose();
                      } else {
                        toggleMember(u.id);
                      }
                    }}
                    className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-violet-50/70 dark:hover:bg-[#161224] transition-colors"
                  >
                    <Avatar uid={u.id} name={u.name} online={isOnline} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm truncate">{u.name}</div>
                      <div className="text-xs text-slate-500 dark:text-[#9c92bc] truncate">
                        @{u.username} · {isOnline ? 'Online' : 'Tap to connect'}
                      </div>
                    </div>
                    {mode !== 'chat' && (
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center border transition-colors shrink-0 ${
                          isSelected
                            ? 'bg-[#7c3aed] border-[#7c3aed] text-white'
                            : 'border-slate-300 dark:border-violet-400/30'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {errorMsg && (
            <div className="px-5 py-2 text-xs font-medium text-rose-500 bg-rose-500/5 border-t border-rose-500/15">
              {errorMsg}
            </div>
          )}

          {mode !== 'chat' && (
            <div className="p-4 border-t border-violet-200/70 dark:border-violet-400/10 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 h-10 rounded-xl bg-violet-50 dark:bg-[#181329] text-sm font-semibold text-slate-700 dark:text-[#b4acd2]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 h-10 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#9333ea] hover:from-[#6d28d9] hover:to-[#7e22ce] text-white text-sm font-semibold shadow-md shadow-violet-600/25 flex items-center gap-2 disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {busy
                    ? 'Saving...'
                    : mode === 'group'
                    ? 'Create Group'
                    : 'Add Members'}
                </span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
