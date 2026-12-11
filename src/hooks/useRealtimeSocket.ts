import { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';

export interface TypingUser {
  uid: string;
  displayName: string;
}

export function useRealtimeSocket(params: {
  enabled: boolean;
  displayName: string;
  presenceVisible: boolean;
  activeConversationId: string | null;
  onRemoteMessage?: (event: {
    conversationId: string;
    messageId: string;
    senderUid: string;
    senderName: string;
    body: string;
    createdAt: string;
  }) => void;
}) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUids, setOnlineUids] = useState<string[]>([]);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, TypingUser[]>>({});
  const onRemoteMessageRef = useRef(params.onRemoteMessage);
  onRemoteMessageRef.current = params.onRemoteMessage;

  useEffect(() => {
    // Vercel Functions do not keep a persistent HTTP server for WebSocket upgrades.
    // Chat messages already synchronize through Firestore onSnapshot; keep WS only
    // for the local long-running Node server where /ws is actually attached.
    const isVercelDeployment =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'vercel.app' ||
        window.location.hostname.endsWith('.vercel.app'));

    if (isVercelDeployment || !params.enabled) {
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (cancelled) return;
      const user = auth.currentUser;
      if (!user || !user.emailVerified) return;

      const token = await user.getIdToken();
      if (cancelled) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            token,
            displayName: params.displayName,
            presenceVisible: params.presenceVisible,
          }),
        );
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data));
          if (data.type === 'auth:ok') {
            setConnected(true);
            if (params.activeConversationId) {
              ws.send(JSON.stringify({ type: 'room:join', conversationId: params.activeConversationId }));
            }
          } else if (data.type === 'presence:list' && Array.isArray(data.onlineUids)) {
            setOnlineUids(data.onlineUids);
          } else if (data.type === 'chat:typing') {
            setTypingByRoom((prev) => {
              const roomUsers = prev[data.conversationId] ?? [];
              const filtered = roomUsers.filter((u) => u.uid !== data.uid);
              return {
                ...prev,
                [data.conversationId]: data.isTyping
                  ? [...filtered, { uid: data.uid, displayName: data.displayName }]
                  : filtered,
              };
            });
          } else if (data.type === 'chat:message') {
            onRemoteMessageRef.current?.(data);
          }
        } catch {
          // ignore malformed ws payload
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 3500);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
    };
  }, [params.enabled, params.displayName]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'presence:set', visible: params.presenceVisible }));
    }
  }, [params.presenceVisible]);

  useEffect(() => {
    const ws = wsRef.current;
    const convId = params.activeConversationId;
    if (ws && ws.readyState === WebSocket.OPEN && convId) {
      ws.send(JSON.stringify({ type: 'room:join', conversationId: convId }));
      return () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'room:leave', conversationId: convId }));
        }
      };
    }
  }, [params.activeConversationId, connected]);

  const emitTyping = useCallback((conversationId: string, isTyping: boolean) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'chat:typing', conversationId, isTyping }));
    }
  }, []);

  const emitMessage = useCallback(
    (payload: { conversationId: string; messageId: string; body: string; senderName: string; createdAt: string }) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'chat:message', ...payload }));
      }
    },
    [],
  );

  return {
    connected,
    onlineUids,
    typingByRoom,
    emitTyping,
    emitMessage,
  };
}
