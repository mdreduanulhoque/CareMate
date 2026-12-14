import { Client } from '@stomp/stompjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SockJS from 'sockjs-client';
import { useAuth } from './useAuth';
import { WebSocketContext } from './useWebSocket';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

function resolveWsEndpointUrl() {
  if (API_BASE_URL) {
    return `${API_BASE_URL}/ws`;
  }
  return `${window.location.origin}/ws`;
}

export function WebSocketProvider({ children }) {
  const { isAuthenticated, token } = useAuth();

  const [connectionStatus, setConnectionStatus] = useState('DISCONNECTED');
  const [connectCount, setConnectCount] = useState(0);

  const clientRef = useRef(null);
  const channelsRef = useRef(new Map());
  const nextSubIdRef = useRef(1);

  const attachChannelSubscription = useCallback((client, destination, channel) => {
    if (!client?.connected || channel.listeners.size === 0) {
      return;
    }
    try {
      if (channel.stompSub) {
        channel.stompSub.unsubscribe();
      }
      channel.stompSub = client.subscribe(destination, (frame) => {
        let parsedBody = frame.body;
        if (frame.body) {
          try {
            parsedBody = JSON.parse(frame.body);
          } catch {
            parsedBody = frame.body;
          }
        }
        channel.listeners.forEach((listener) => {
          try {
            listener(parsedBody, frame);
          } catch {
            // Isolate listener errors so other subscribers on the same destination still receive events
          }
        });
      });
    } catch {
      channel.stompSub = null;
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      if (clientRef.current) {
        clientRef.current.deactivate();
        clientRef.current = null;
      }
      setConnectionStatus('DISCONNECTED');
      setConnectCount(0);
      return undefined;
    }

    let isDisposed = false;
    let hasConnectedOnce = false;
    const activeChannels = channelsRef.current;
    setConnectionStatus('CONNECTING');

    const stompClient = new Client({
      webSocketFactory: () => new SockJS(resolveWsEndpointUrl()),
      connectHeaders: {
        Authorization: `Bearer ${token}`,
      },
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      debug: () => {},
      onConnect: () => {
        if (isDisposed) {
          return;
        }
        hasConnectedOnce = true;
        setConnectionStatus('CONNECTED');
        setConnectCount((prev) => prev + 1);

        activeChannels.forEach((channel, destination) => {
          attachChannelSubscription(stompClient, destination, channel);
        });
      },
      onDisconnect: () => {
        if (!isDisposed) {
          setConnectionStatus('DISCONNECTED');
        }
      },
      onWebSocketClose: () => {
        if (!isDisposed) {
          setConnectionStatus(hasConnectedOnce ? 'RECONNECTING' : 'CONNECTING');
        }
      },
      onStompError: () => {
        if (!isDisposed) {
          setConnectionStatus('RECONNECTING');
        }
      },
    });

    clientRef.current = stompClient;
    stompClient.activate();

    return () => {
      isDisposed = true;
      activeChannels.forEach((channel) => {
        if (channel.stompSub) {
          try {
            channel.stompSub.unsubscribe();
          } catch {
            // Ignore teardown errors when socket is already closing
          }
          channel.stompSub = null;
        }
      });
      stompClient.deactivate();
      if (clientRef.current === stompClient) {
        clientRef.current = null;
      }
    };
  }, [isAuthenticated, token, attachChannelSubscription]);

  const subscribe = useCallback(
    (destination, handler) => {
      const id = nextSubIdRef.current++;
      let channel = channelsRef.current.get(destination);
      const isNewChannel = !channel;
      if (!channel) {
        channel = { stompSub: null, listeners: new Map() };
        channelsRef.current.set(destination, channel);
      }
      channel.listeners.set(id, handler);

      if ((isNewChannel || !channel.stompSub) && clientRef.current?.connected) {
        attachChannelSubscription(clientRef.current, destination, channel);
      }

      return () => {
        const current = channelsRef.current.get(destination);
        if (!current) {
          return;
        }
        current.listeners.delete(id);
        if (current.listeners.size === 0) {
          if (current.stompSub) {
            try {
              current.stompSub.unsubscribe();
            } catch {
              // Ignore unsubscribe errors on closed sockets
            }
          }
          channelsRef.current.delete(destination);
        }
      };
    },
    [attachChannelSubscription]
  );

  const publish = useCallback((destination, payload) => {
    const client = clientRef.current;
    if (!client?.connected) {
      return false;
    }
    try {
      client.publish({
        destination,
        body: JSON.stringify(payload),
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const value = useMemo(
    () => ({
      connectionStatus,
      isConnected: connectionStatus === 'CONNECTED',
      connectCount,
      subscribe,
      publish,
    }),
    [connectionStatus, connectCount, subscribe, publish]
  );

  return <WebSocketContext.Provider value={value}>{children}</WebSocketContext.Provider>;
}
