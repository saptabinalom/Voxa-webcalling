import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
} from 'lucide-react';
import { Socket } from 'socket.io-client';
import { ActiveCallState } from '../types';
import { Avatar } from './Avatar';
import { formatDuration, startRingtone, stopRingtone } from '../utils/api';

interface RemoteStreamEntry {
  sid: string;
  cid?: string;
  name: string;
  stream: MediaStream;
  isScreen: boolean;
  hasVideo: boolean;
}

interface CallOverlayProps {
  socket: Socket | null;
  mySid: string;
  myName: string;
  myCid: string;
  iceServers: RTCIceServer[];
  callState: ActiveCallState | null;
  inCall: boolean;
  dismissed: boolean;
  localStream: MediaStream | null;
  onAccept: () => void;
  onDecline: () => void;
  onHangup: () => void;
  onLocalStreamUpdate: (s: MediaStream | null) => void;
  onToast: (msg: string) => void;
}

function StreamVideo({
  stream,
  muted = false,
  mirrored = false,
  contain = false,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  contain?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {});
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      className={`w-full h-full ${contain ? 'object-contain' : 'object-cover'} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

export function CallOverlay({
  socket,
  mySid,
  myName,
  myCid,
  iceServers,
  callState,
  inCall,
  dismissed,
  localStream,
  onAccept,
  onDecline,
  onHangup,
  onLocalStreamUpdate,
  onToast,
}: CallOverlayProps) {
  const [minimized, setMinimized] = useState(false);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [screenSharing, setScreenSharing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [remoteEntries, setRemoteEntries] = useState<RemoteStreamEntry[]>([]);

  const peersRef = useRef<Record<string, RTCPeerConnection & { _mk?: boolean; _main?: string; _ss?: RTCRtpSender | null }>>({});
  const pendIceRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const scrIdsRef = useRef<Record<string, string>>({});
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const callStateRef = useRef<ActiveCallState | null>(callState);
  callStateRef.current = callState;
  const localStreamRef = useRef<MediaStream | null>(localStream);
  localStreamRef.current = localStream;

  const mode: 'in' | 'out' | 'live' | null = inCall
    ? callState && callState.parts.length > 1
      ? 'live'
      : 'out'
    : callState && callState.ringing && !dismissed
    ? 'in'
    : null;

  // Ringtone management
  useEffect(() => {
    if (mode === 'in') {
      startRingtone('in');
    } else if (mode === 'out') {
      startRingtone('out');
    } else {
      stopRingtone();
    }
    return () => stopRingtone();
  }, [mode]);

  // Live timer
  useEffect(() => {
    if (mode === 'live') {
      const startTs = callState?.startedAt || Date.now();
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startTs) / 1000)));
      const iv = setInterval(() => {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startTs) / 1000)));
      }, 1000);
      return () => clearInterval(iv);
    } else {
      setElapsedSec(0);
    }
  }, [mode, callState?.startedAt]);

  // Reset minimized and local controls when call ends
  useEffect(() => {
    if (!inCall) {
      cleanupWebRtc();
      setMinimized(false);
      setMuted(false);
      setCamOff(false);
      setScreenSharing(false);
    }
  }, [inCall]);

  // Sync local camOff state with initial video track
  useEffect(() => {
    if (localStream) {
      const vt = localStream.getVideoTracks()[0];
      setCamOff(!vt || !vt.enabled);
    }
  }, [localStream]);

  function refreshRemoteEntryMeta(sid: string, stream: MediaStream, isScreen: boolean) {
    const part = callStateRef.current?.parts.find((p) => p.id === sid);
    const name = isScreen ? `${part?.name || 'User'}'s screen` : part?.name || 'Participant';
    const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
    setRemoteEntries((prev) => {
      const idx = prev.findIndex((e) => e.sid === sid && e.isScreen === isScreen);
      const nextItem: RemoteStreamEntry = { sid, cid: part?.cid, name, stream, isScreen, hasVideo };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = nextItem;
        return copy;
      }
      return [...prev, nextItem];
    });
  }

  function createPeer(remoteSid: string) {
    if (peersRef.current[remoteSid]) return peersRef.current[remoteSid];
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 4,
    }) as RTCPeerConnection & { _mk?: boolean; _main?: string; _ss?: RTCRtpSender | null };

    peersRef.current[remoteSid] = pc;
    pc._mk = false;

    pc.onnegotiationneeded = async () => {
      try {
        if (pc.signalingState !== 'stable') return;
        pc._mk = true;
        await pc.setLocalDescription();
        socket?.emit('signal', { to: remoteSid, data: { sdp: pc.localDescription } });
      } catch {
        // ignore
      } finally {
        pc._mk = false;
      }
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket?.emit('signal', { to: remoteSid, data: { ice: e.candidate } });
      }
    };

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'failed') {
        try {
          pc.restartIce();
        } catch {}
      } else if (st === 'disconnected') {
        setTimeout(() => {
          if (peersRef.current[remoteSid] === pc && pc.iceConnectionState === 'disconnected') {
            try {
              pc.restartIce();
            } catch {}
          }
        }, 4000);
      }
    };

    pc.ontrack = (e) => {
      const s = e.streams[0];
      if (!s) return;
      if (!pc._main && scrIdsRef.current[remoteSid] !== s.id) {
        pc._main = s.id;
      }
      const isScreen = s.id !== pc._main || scrIdsRef.current[remoteSid] === s.id;
      refreshRemoteEntryMeta(remoteSid, s, isScreen);
      e.track.onmute = () => refreshRemoteEntryMeta(remoteSid, s, isScreen);
      e.track.onunmute = () => refreshRemoteEntryMeta(remoteSid, s, isScreen);
      s.onaddtrack = () => refreshRemoteEntryMeta(remoteSid, s, isScreen);
      s.onremovetrack = () => refreshRemoteEntryMeta(remoteSid, s, isScreen);
    };

    const ls = localStreamRef.current;
    if (ls) {
      ls.getTracks().forEach((t) => pc.addTrack(t, ls));
    }
    if (screenStreamRef.current && screenTrackRef.current) {
      pc._ss = pc.addTrack(screenTrackRef.current, screenStreamRef.current);
      socket?.emit('signal', { to: remoteSid, data: { scr: screenStreamRef.current.id } });
    }
    return pc;
  }

  function dropPeer(remoteSid: string) {
    const pc = peersRef.current[remoteSid];
    if (pc) {
      pc.close();
      delete peersRef.current[remoteSid];
    }
    delete pendIceRef.current[remoteSid];
    delete scrIdsRef.current[remoteSid];
    setRemoteEntries((prev) => prev.filter((e) => e.sid !== remoteSid));
  }

  function cleanupWebRtc() {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenStreamRef.current = null;
      screenTrackRef.current = null;
    }
    Object.keys(peersRef.current).forEach(dropPeer);
    setRemoteEntries([]);
  }

  // Socket WebRTC signaling listeners
  useEffect(() => {
    if (!socket) return;

    const handlePeers = (payload: { room: string; peers: string[] }) => {
      payload.peers.forEach((id) => createPeer(id));
    };

    const handleLeft = (payload: { room: string; sid: string }) => {
      dropPeer(payload.sid);
    };

    const handleSignal = async ({ from, data }: { from: string; data: any }) => {
      if (!inCall) return;
      if ('scr' in data) {
        if (data.scr) {
          scrIdsRef.current[from] = data.scr;
        } else {
          delete scrIdsRef.current[from];
          setRemoteEntries((prev) => prev.filter((e) => !(e.sid === from && e.isScreen)));
        }
        return;
      }
      try {
        if (data.sdp) {
          const pc = createPeer(from);
          const polite = mySid > from;
          if (data.sdp.type === 'offer' && (pc._mk || pc.signalingState !== 'stable') && !polite) {
            return;
          }
          await pc.setRemoteDescription(data.sdp);
          const q = pendIceRef.current[from] || [];
          pendIceRef.current[from] = [];
          for (const c of q) {
            await pc.addIceCandidate(c).catch(() => {});
          }
          if (data.sdp.type === 'offer') {
            await pc.setLocalDescription();
            socket.emit('signal', { to: from, data: { sdp: pc.localDescription } });
          }
        } else if (data.ice) {
          const pc = peersRef.current[from];
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(data.ice).catch(() => {});
          } else {
            pendIceRef.current[from] = pendIceRef.current[from] || [];
            pendIceRef.current[from].push(data.ice);
          }
        }
      } catch {
        // ignore signaling race
      }
    };

    socket.on('call_peers', handlePeers);
    socket.on('call_left', handleLeft);
    socket.on('signal', handleSignal);

    return () => {
      socket.off('call_peers', handlePeers);
      socket.off('call_left', handleLeft);
      socket.off('signal', handleSignal);
    };
  }, [socket, inCall, mySid, iceServers]);

  function toggleMute() {
    if (!localStream) return;
    const next = !muted;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  }

  async function toggleCamera() {
    if (!localStream) return;
    const vt = localStream.getVideoTracks()[0];
    if (!vt || vt.readyState !== 'live') {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const nt = s.getVideoTracks()[0];
        if (!inCall) {
          nt.stop();
          return;
        }
        localStream.addTrack(nt);
        nt.enabled = true;
        setCamOff(false);
        Object.values(peersRef.current).forEach((pc) => {
          try {
            pc.addTrack(nt, localStream);
          } catch {}
        });
        onLocalStreamUpdate(new MediaStream(localStream.getTracks()));
      } catch (e: any) {
        onToast(
          e?.name === 'NotAllowedError'
            ? 'Camera is blocked in browser settings'
            : 'Could not start camera'
        );
      }
      return;
    }
    const nextOff = !camOff;
    vt.enabled = !nextOff;
    setCamOff(nextOff);
  }

  async function flipCamera() {
    if (!localStream) return;
    const nextFacing = facing === 'user' ? 'environment' : 'user';
    const oldTrack = localStream.getVideoTracks()[0];
    if (oldTrack) oldTrack.stop();
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const nt = s.getVideoTracks()[0];
      if (oldTrack) localStream.removeTrack(oldTrack);
      localStream.addTrack(nt);
      nt.enabled = !camOff;
      setFacing(nextFacing);
      Object.values(peersRef.current).forEach((pc) => {
        const sender = pc.getSenders().find((x) => x.track?.kind === 'video');
        sender?.replaceTrack(nt).catch(() => {});
      });
      onLocalStreamUpdate(new MediaStream(localStream.getTracks()));
    } catch {
      onToast('Could not switch camera');
    }
  }

  async function toggleScreenShare() {
    if (screenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        screenStreamRef.current = null;
        screenTrackRef.current = null;
      }
      Object.entries(peersRef.current).forEach(([id, pc]) => {
        if (pc._ss) {
          try {
            pc.removeTrack(pc._ss);
          } catch {}
          pc._ss = null;
        }
        socket?.emit('signal', { to: id, data: { scr: null } });
      });
      setScreenSharing(false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      onToast('Screen sharing is not supported in this browser');
      return;
    }
    try {
      const scr = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = scr.getVideoTracks()[0];
      if (!track) return;
      screenStreamRef.current = scr;
      screenTrackRef.current = track;
      setScreenSharing(true);

      track.onended = () => {
        toggleScreenShare();
      };

      Object.entries(peersRef.current).forEach(([id, pc]) => {
        pc._ss = pc.addTrack(track, scr);
        socket?.emit('signal', { to: id, data: { scr: scr.id } });
      });
    } catch {
      onToast('Screen sharing cancelled');
    }
  }

  if (!mode) return null;

  const hasLocalVideo = Boolean(localStream?.getVideoTracks().some((t) => t.readyState === 'live') && !camOff);
  const isDuo = mode === 'live' && remoteEntries.length === 1;

  // Floating PiP Call Widget when minimized
  if (minimized && mode === 'live') {
    const primaryRemote = remoteEntries[0];
    return (
      <div className="fixed bottom-20 right-4 z-50 w-56 rounded-2xl overflow-hidden bg-[#100d1b] border border-violet-400/20 shadow-2xl text-white">
        <div className="relative h-32 bg-[#07060b] flex items-center justify-center">
          {primaryRemote && primaryRemote.hasVideo ? (
            <StreamVideo stream={primaryRemote.stream} contain={primaryRemote.isScreen} />
          ) : (
            <Avatar uid={primaryRemote?.cid} name={primaryRemote?.name || callState?.roomName || 'Call'} size="lg" />
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 py-2 flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{primaryRemote?.name || callState?.roomName}</div>
              <div className="font-mono text-[11px] tabular-nums text-[#c084fc]">{formatDuration(elapsedSec)}</div>
            </div>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call"
              className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-around py-2 px-3 bg-[#181329]">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className={`w-9 h-9 rounded-full flex items-center justify-center ${
              muted ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onHangup}
            aria-label="End call"
            className="w-9 h-9 rounded-full bg-rose-600 hover:bg-rose-700 flex items-center justify-center"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#07060b] text-white select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_45%_at_50%_0%,rgba(139,92,246,0.18),transparent_72%)]"
      />
      {/* Top Call Bar */}
      <div className="relative flex items-center justify-between px-4 sm:px-6 py-4 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display font-semibold text-sm sm:text-base truncate">
            {callState?.roomName || 'Call'}
          </span>
          {mode === 'live' && (
            <span className="font-mono text-xs tabular-nums text-[#c084fc]">
              {formatDuration(elapsedSec)}
            </span>
          )}
        </div>
        {mode === 'live' && (
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="Minimize call"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Ringing View (Incoming or Outgoing) */}
      {mode !== 'live' && (
        <div className="relative flex-1 flex flex-col items-center justify-center px-6 text-center">
          <div className="relative mb-7">
            <div className="absolute -inset-6 rounded-full border border-[#a855f7]/45 animate-ping" />
            <div className="relative w-32 h-32 rounded-full bg-[#131021] ring-1 ring-violet-400/25 flex items-center justify-center shadow-[0_0_32px_rgba(139,92,246,0.28)]">
              <Avatar
                uid={mode === 'in' ? callState?.starter_cid : undefined}
                name={mode === 'in' ? callState?.starter_name || '?' : callState?.roomName || 'Call'}
                isGroup={mode === 'out' && callState?.room === 'main'}
                size="xl"
              />
            </div>
          </div>

          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            {mode === 'in' ? callState?.starter_name : callState?.roomName}
          </h2>
          <p className="text-sm text-[#9c92bc] mt-2">
            {mode === 'in'
              ? callState?.video
                ? 'Incoming video call...'
                : 'Incoming voice call...'
              : 'Calling...'}
          </p>
        </div>
      )}

      {/* Live Video / Audio Grid */}
      {mode === 'live' && (
        <div className="relative flex-1 p-3 sm:p-5 min-h-0">
          {isDuo ? (
            <div className="relative w-full h-full rounded-3xl overflow-hidden bg-[#100d1b] border border-violet-400/15 shadow-2xl">
              {remoteEntries[0].hasVideo ? (
                <StreamVideo stream={remoteEntries[0].stream} contain={remoteEntries[0].isScreen} />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3">
                  <Avatar uid={remoteEntries[0].cid} name={remoteEntries[0].name} size="xl" />
                  <span className="font-display text-lg font-semibold">{remoteEntries[0].name}</span>
                </div>
              )}
              <div className="absolute left-4 bottom-4 px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md text-xs font-medium border border-white/10">
                {remoteEntries[0].name}
              </div>

              {/* Corner Local PiP */}
              <div className="absolute right-4 top-4 w-28 sm:w-36 aspect-[3/4] rounded-2xl overflow-hidden bg-[#181329] border border-violet-400/30 shadow-2xl flex items-center justify-center">
                {hasLocalVideo ? (
                  <StreamVideo stream={localStream} muted mirrored={facing === 'user'} />
                ) : (
                  <Avatar uid={myCid} name={myName} size="md" />
                )}
                <div className="absolute left-2 bottom-1.5 text-[11px] bg-black/60 px-2 py-0.5 rounded-md">You</div>
              </div>
            </div>
          ) : (
            <div className="w-full h-full grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr">
              {/* Local Tile */}
              <div className="relative rounded-3xl overflow-hidden bg-[#100d1b] border border-violet-400/15 flex items-center justify-center">
                {hasLocalVideo ? (
                  <StreamVideo stream={localStream} muted mirrored={facing === 'user'} />
                ) : (
                  <Avatar uid={myCid} name={myName} size="lg" />
                )}
                <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-xs font-medium">
                  You {muted ? '(Muted)' : ''}
                </div>
              </div>

              {/* Remote Tiles */}
              {remoteEntries.map((entry) => (
                <div
                  key={`${entry.sid}-${entry.isScreen ? 'scr' : 'cam'}`}
                  className={`relative rounded-3xl overflow-hidden bg-[#100d1b] border border-violet-400/15 flex items-center justify-center ${
                    entry.isScreen ? 'sm:col-span-2' : ''
                  }`}
                >
                  {entry.hasVideo ? (
                    <StreamVideo stream={entry.stream} contain={entry.isScreen} />
                  ) : (
                    <Avatar uid={entry.cid} name={entry.name} size="lg" />
                  )}
                  <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-xs font-medium">
                    {entry.name}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating Glass Call Controls Dock */}
      <div className="relative px-4 py-5 pb-7 flex items-center justify-center z-10">
        {mode === 'in' ? (
          <div className="flex items-center gap-12">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onDecline}
                aria-label="Decline call"
                className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 flex items-center justify-center shadow-lg transition-transform active:scale-95"
              >
                <PhoneOff className="w-7 h-7" />
              </button>
              <span className="text-xs text-[#9c92bc]">Decline</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onAccept}
                aria-label="Accept call"
                className="w-16 h-16 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#c084fc] hover:from-[#6d28d9] hover:to-[#a855f7] text-white flex items-center justify-center shadow-lg shadow-violet-600/40 animate-pulse transition-transform active:scale-95"
              >
                {callState?.video ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
              </button>
              <span className="text-xs text-[#9c92bc]">Accept</span>
            </div>
          </div>
        ) : (
          <div className="inline-flex items-center gap-3 sm:gap-4 px-4 py-3 rounded-full bg-[#131021]/90 backdrop-blur-xl border border-violet-400/20 shadow-2xl">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              title={muted ? 'Unmute' : 'Mute'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                muted ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              aria-label={hasLocalVideo ? 'Turn camera off' : 'Turn camera on'}
              title={hasLocalVideo ? 'Camera off' : 'Camera on'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                !hasLocalVideo ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {hasLocalVideo ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
            </button>

            {hasLocalVideo && (
              <button
                type="button"
                onClick={flipCamera}
                aria-label="Switch front/back camera"
                title="Switch camera"
                className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleScreenShare}
              aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
              title="Share screen"
              className={`hidden sm:flex w-12 h-12 rounded-full items-center justify-center transition-colors ${
                screenSharing ? 'bg-[#8b5cf6] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <MonitorUp className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onHangup}
              aria-label="End call"
              title="End call"
              className="w-12 h-12 px-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
