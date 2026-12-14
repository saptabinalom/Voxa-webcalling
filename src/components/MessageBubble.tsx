import React, { useState } from 'react';
import {
  Copy,
  CornerUpLeft,
  Phone,
  PhoneMissed,
  SmilePlus,
  Trash2,
  Video,
  MoreHorizontal,
  ExternalLink,
} from 'lucide-react';
import { ChatMessage } from '../types';
import { formatClockTime, formatDuration, isSafeHttpUrl } from '../utils/api';
import { Avatar } from './Avatar';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍', '🥰'];
const MORE_REACTIONS = [
  '😀', '😁', '😆', '😅', '🤣', '😊', '😇', '🙂', '😉', '😍', '😘', '😋',
  '😎', '🤩', '🥳', '😏', '😒', '😔', '😭', '😡', '🤯', '😱', '🤔', '🙄',
  '😴', '🤝', '🙏', '👏', '🙌', '💪', '👎', '👌', '✌️', '💔', '💯', '✨',
  '🎉', '🎁', '🌹',
];

interface MessageBubbleProps {
  msg: ChatMessage;
  myCid: string;
  token: string;
  isGroup: boolean;
  onReact: (mid: string, emoji: string) => void;
  onDelete: (mid: string) => void;
  onReply: (msg: ChatMessage) => void;
  onCopy: (text: string) => void;
  onCallback: (video: boolean) => void;
  onOpenDm?: (cid: string) => void;
  onToast: (msg: string) => void;
}

function renderLinkifiedText(text: string, isOwn: boolean) {
  const re = /(https?:\/\/[^\s<]+)/gi;
  const parts = text.split(re);
  return parts.map((part, idx) => {
    if (re.test(part) && isSafeHttpUrl(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={`underline break-all ${
            isOwn ? 'text-violet-100 hover:text-white' : 'text-[#7c3aed] dark:text-[#c084fc] hover:underline'
          }`}
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function MessageBubble({
  msg,
  myCid,
  token,
  isGroup,
  onReact,
  onDelete,
  onReply,
  onCopy,
  onCallback,
  onOpenDm,
  onToast,
}: MessageBubbleProps) {
  const isOwn = msg.cid === myCid;
  const [pickerOpen, setPickerOpen] = useState<'quick' | 'full' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // Group reactions by emoji
  const groupedReactions = React.useMemo(() => {
    const map = new Map<string, [string, string, string][]>();
    (msg.rx || []).forEach((r) => {
      const list = map.get(r[1]) || [];
      list.push(r);
      map.set(r[1], list);
    });
    return Array.from(map.entries());
  }, [msg.rx]);

  const myReaction = (msg.rx || []).find((r) => r[0] === myCid)?.[1];

  return (
    <div
      className={`group relative flex flex-col max-w-[85%] sm:max-w-[70%] ${
        isOwn ? 'self-end items-end' : 'self-start items-start'
      }`}
      onMouseLeave={() => {
        setPickerOpen(null);
        setMenuOpen(false);
      }}
    >
      <div className="relative flex items-end gap-1.5 max-w-full">
        {/* Left hover actions for own messages */}
        {isOwn && !msg.pd && (
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 mb-1">
            <button
              type="button"
              onClick={() => setPickerOpen(pickerOpen ? null : 'quick')}
              aria-label="React to message"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
            >
              <SmilePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Message options"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main Bubble */}
        <div
          onContextMenu={(e) => {
            if (msg.pd) return;
            e.preventDefault();
            setMenuOpen(true);
          }}
          className={`relative px-3.5 py-2.5 rounded-2xl text-[14.5px] leading-relaxed break-words transition-opacity ${
            msg.pd ? 'opacity-60' : 'opacity-100'
          } ${
            isOwn
              ? 'bg-gradient-to-br from-[#6d28d9] via-[#7c3aed] to-[#9333ea] text-white rounded-br-sm ring-1 ring-inset ring-white/15 shadow-sm shadow-violet-950/25'
              : 'bg-white dark:bg-[#141122] text-[#141122] dark:text-[#f5f3ff] border border-violet-200/70 dark:border-violet-400/15 rounded-bl-sm shadow-xs'
          }`}
        >
          {/* Group sender header */}
          {!isOwn && isGroup && (
            <button
              type="button"
              onClick={() => onOpenDm?.(msg.cid)}
              title={`Message ${msg.name} directly`}
              className="flex items-center gap-1.5 mb-1 hover:underline text-left"
            >
              <Avatar uid={msg.cid} name={msg.name} size="xs" />
              <span className="text-xs font-semibold text-[#7c3aed] dark:text-[#c084fc]">{msg.name}</span>
            </button>
          )}

          {/* Quoted Reply */}
          {msg.reply && (
            <div
              className={`mb-1.5 px-2.5 py-1.5 rounded-xl text-xs ${
                isOwn
                  ? 'bg-black/25 text-white/90'
                  : 'bg-violet-50 dark:bg-[#0b0914] text-slate-600 dark:text-[#9c92bc]'
              }`}
            >
              <div className="font-semibold text-[#7c3aed] dark:text-[#c084fc] truncate">{msg.reply.name}</div>
              <div className="truncate opacity-85">{msg.reply.text || 'Voice message'}</div>
            </div>
          )}

          {/* Call Log Message */}
          {msg.cl ? (
            <div className="flex items-center gap-3 min-w-[210px] py-0.5">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  !isOwn && msg.cl.r !== 'done'
                    ? 'bg-rose-500/15 text-rose-500'
                    : isOwn
                    ? 'bg-white/15 text-white'
                    : 'bg-[#7c3aed]/15 text-[#7c3aed] dark:text-[#c084fc]'
                }`}
              >
                {msg.cl.r !== 'done' && !isOwn ? (
                  <PhoneMissed className="w-5 h-5" />
                ) : msg.cl.v ? (
                  <Video className="w-5 h-5" />
                ) : (
                  <Phone className="w-5 h-5" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm">
                  {msg.cl.r === 'done'
                    ? `${msg.cl.v ? 'Video' : 'Voice'} call`
                    : isOwn
                    ? `${msg.cl.v ? 'Video' : 'Voice'} call`
                    : `${msg.cl.r === 'declined' ? 'Declined' : 'Missed'} ${msg.cl.v ? 'video' : 'voice'} call`}
                </div>
                <div className={`text-xs ${isOwn ? 'text-white/75' : 'text-slate-500 dark:text-[#8696a0]'}`}>
                  {msg.cl.r === 'done'
                    ? `${isOwn ? 'You' : msg.name} · ${formatDuration(msg.cl.d)}`
                    : msg.cl.r === 'declined'
                    ? 'Declined'
                    : msg.cl.r === 'cancel'
                    ? 'Cancelled'
                    : 'No answer'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onCallback(Boolean(msg.cl?.v))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                  isOwn
                    ? 'bg-white/15 hover:bg-white/25 text-white'
                    : 'bg-violet-50 dark:bg-[#1c1730] hover:bg-violet-100 dark:hover:bg-white/10 text-[#7c3aed] dark:text-[#c084fc]'
                }`}
              >
                Call back
              </button>
            </div>
          ) : msg.au ? (
            <VoiceMessagePlayer
              audioId={msg.au}
              mid={msg.mid}
              durationSec={msg.dur || 0}
              waveStr={msg.wv}
              token={token}
              isOwn={isOwn}
              onError={onToast}
            />
          ) : (
            <div className="whitespace-pre-wrap">{renderLinkifiedText(msg.text, isOwn)}</div>
          )}

          {/* Link Preview Card */}
          {msg.pv && isSafeHttpUrl(msg.pv.url) && (
            <a
              href={msg.pv.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`mt-2 block rounded-xl overflow-hidden border transition-colors ${
                isOwn
                  ? 'bg-black/25 border-white/15 hover:bg-black/35'
                  : 'bg-[#f7f6fb] dark:bg-[#0e0c18] border-violet-200/80 dark:border-violet-400/15 hover:bg-violet-50 dark:hover:bg-white/5'
              }`}
            >
              {msg.pv.image && isSafeHttpUrl(msg.pv.image) && (
                <img
                  src={msg.pv.image}
                  alt={msg.pv.title || 'Link preview'}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                  className="w-full max-h-40 object-cover"
                />
              )}
              <div className="p-2.5 space-y-0.5">
                {msg.pv.site && (
                  <div
                    className={`text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1 ${
                      isOwn ? 'text-violet-200' : 'text-[#7c3aed] dark:text-[#c084fc]'
                    }`}
                  >
                    <span className="truncate">{msg.pv.site}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </div>
                )}
                {msg.pv.title && <div className="text-xs font-semibold line-clamp-2">{msg.pv.title}</div>}
                {msg.pv.desc && (
                  <div className={`text-xs line-clamp-2 ${isOwn ? 'text-white/75' : 'text-slate-500 dark:text-[#8696a0]'}`}>
                    {msg.pv.desc}
                  </div>
                )}
              </div>
            </a>
          )}

          {/* Timestamp */}
          <div
            className={`mt-1 flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums ${
              isOwn ? 'text-white/70' : 'text-slate-400 dark:text-[#8696a0]'
            }`}
          >
            <span>{formatClockTime(msg.ts)}</span>
          </div>
        </div>

        {/* Right hover actions for incoming messages */}
        {!isOwn && !msg.pd && (
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 mb-1">
            <button
              type="button"
              onClick={() => setPickerOpen(pickerOpen ? null : 'quick')}
              aria-label="React to message"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
            >
              <SmilePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Message options"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick / Full Emoji Picker Popover */}
        {pickerOpen && (
          <div
            className={`absolute bottom-full mb-2 z-30 bg-white dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20 shadow-lg ${
              isOwn ? 'right-0' : 'left-0'
            } ${
              pickerOpen === 'full'
                ? 'rounded-2xl p-2.5 grid grid-cols-8 gap-1 w-72 max-h-56 overflow-y-auto'
                : 'rounded-full px-2 py-1 flex items-center gap-1'
            }`}
          >
            {(pickerOpen === 'full' ? MORE_REACTIONS : QUICK_REACTIONS).map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setPickerOpen(null);
                  onReact(msg.mid, em);
                }}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-lg hover:scale-125 transition-transform ${
                  myReaction === em ? 'bg-[#8b5cf6]/25 ring-1 ring-[#8b5cf6]' : ''
                }`}
              >
                {em}
              </button>
            ))}
            {pickerOpen === 'quick' && (
              <button
                type="button"
                onClick={() => setPickerOpen('full')}
                aria-label="More reactions"
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold text-slate-500 dark:text-[#8696a0] hover:bg-black/5 dark:hover:bg-white/10"
              >
                +
              </button>
            )}
          </div>
        )}

        {/* Context Menu Popover */}
        {menuOpen && (
          <div
            className={`absolute bottom-full mb-2 z-30 w-44 rounded-xl bg-white dark:bg-[#181329] border border-violet-200 dark:border-violet-400/20 shadow-lg py-1 ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            {!msg.cl && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReply(msg);
                }}
                className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-violet-50 dark:hover:bg-white/10"
              >
                <CornerUpLeft className="w-4 h-4 text-slate-500" />
                <span>Reply</span>
              </button>
            )}
            {msg.text && !msg.au && !msg.cl && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCopy(msg.text);
                }}
                className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-violet-50 dark:hover:bg-white/10"
              >
                <Copy className="w-4 h-4 text-slate-500" />
                <span>Copy text</span>
              </button>
            )}
            {isOwn && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(msg.mid);
                }}
                className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete for everyone</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Reaction Chips */}
      {groupedReactions.length > 0 && (
        <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
          {groupedReactions.map(([em, list]) => {
            const mine = list.some((r) => r[0] === myCid);
            return (
              <button
                key={em}
                type="button"
                onClick={() => onReact(msg.mid, em)}
                title={list.map((r) => r[2]).join(', ')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition-colors ${
                  mine
                    ? 'bg-[#8b5cf6]/25 border-[#8b5cf6]/60 text-slate-900 dark:text-white'
                    : 'bg-white dark:bg-[#181329] border-violet-200 dark:border-violet-400/15 text-slate-700 dark:text-[#f5f3ff]'
                }`}
              >
                <span>{em}</span>
                {list.length > 1 && <span className="font-mono text-[11px] tabular-nums">{list.length}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
