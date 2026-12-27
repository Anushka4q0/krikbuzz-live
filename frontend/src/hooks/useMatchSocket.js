import { useEffect, useRef, useState } from 'react';
import { getWsBaseUrl } from '../lib/api.js';

export function useMatchSocket({
  matchId,
  initialSeq = 0,
  onBall,
  onCommentary,
  onChat,
  onLeaderboard,
  onMatchReset
}) {
  const [status, setStatus] = useState('connecting');
  const lastSeqRef = useRef(initialSeq);
  const handlersRef = useRef({ onBall, onCommentary, onChat, onLeaderboard, onMatchReset });

  useEffect(() => {
    handlersRef.current = { onBall, onCommentary, onChat, onLeaderboard, onMatchReset };
  }, [onBall, onCommentary, onChat, onLeaderboard, onMatchReset]);

  useEffect(() => {
    lastSeqRef.current = initialSeq;
  }, [matchId, initialSeq]);

  useEffect(() => {
    if (!matchId) return undefined;

    let cancelled = false;
    let ws = null;
    let reconnectTimer = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const wsUrl = `${getWsBaseUrl()}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ball') {
            if (typeof msg.seq === 'number' && msg.seq > lastSeqRef.current) {
              lastSeqRef.current = msg.seq;
              handlersRef.current.onBall?.(msg);
            }
          } else if (msg.type === 'commentary') {
            handlersRef.current.onCommentary?.(msg);
          } else if (msg.type === 'chat') {
            handlersRef.current.onChat?.(msg.message);
          } else if (msg.type === 'leaderboard') {
            handlersRef.current.onLeaderboard?.(msg.leaderboard);
          } else if (msg.type === 'match_reset') {
            handlersRef.current.onMatchReset?.(msg);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setStatus('reconnecting');
        attempt += 1;
        const delay = Math.min(5000, 500 * 2 ** Math.min(attempt - 1, 3));
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { status };
}
