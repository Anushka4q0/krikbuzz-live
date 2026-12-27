import { WebSocketServer } from 'ws';
import { prisma } from '../db.js';
import { config } from '../config.js';

/**
 * WebSocket Hub implementing:
 *   /ws?matchId=<id>&since=<seq>
 * Guarantees:
 * - Replay of all balls with seq > since in ascending order before live delivery
 * - Buffered handoff during replay DB query so zero balls are missed or duplicated
 * - Sub-second broadcast to all connected clients watching a match
 */
export class MatchWebSocketHub {
  constructor() {
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<clientState>
    this.heartbeatInterval = null;
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 64 * 1024
    });

    httpServer.on('upgrade', (request, socket, head) => {
      try {
        const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
        if (url.pathname !== '/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }

        const origin = request.headers.origin;
        if (origin && config.corsOrigins.length > 0 && !config.corsOrigins.includes('*')) {
          const allowed = config.corsOrigins.some((o) => o === origin);
          if (!allowed && config.nodeEnv === 'production') {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
        }

        const matchId = url.searchParams.get('matchId');
        if (!matchId) {
          socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
          socket.destroy();
          return;
        }

        const rawSince = url.searchParams.get('since');
        const since = rawSince !== null ? Math.max(0, Number.parseInt(rawSince, 10) || 0) : 0;

        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.handleConnection(ws, matchId, since);
        });
      } catch {
        socket.destroy();
      }
    });

    this.heartbeatInterval = setInterval(() => {
      if (!this.wss) return;
      for (const ws of this.wss.clients) {
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        if (ws.readyState === 1) {
          ws.ping();
        }
      }
    }, 30_000);
  }

  async handleConnection(ws, matchId, since) {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const clientState = {
      ws,
      matchId,
      lastSentSeq: since,
      ready: false,
      buffer: []
    };

    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(clientState);

    ws.on('close', () => {
      const room = this.rooms.get(matchId);
      if (room) {
        room.delete(clientState);
        if (room.size === 0) {
          this.rooms.delete(matchId);
        }
      }
    });

    ws.on('error', () => {
      // Handled via close
    });

    try {
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'error', message: `Match ${matchId} not found` }));
          ws.close(1008, 'Match not found');
        }
        return;
      }

      // Query missing balls strictly after `since`
      const missingBalls = await prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: since }
        },
        orderBy: { seq: 'asc' }
      });

      if (ws.readyState !== 1) return;

      for (const ball of missingBalls) {
        if (ball.seq > clientState.lastSentSeq) {
          ws.send(
            JSON.stringify({
              type: 'ball',
              matchId,
              seq: ball.seq,
              replay: true,
              ball
            })
          );
          clientState.lastSentSeq = ball.seq;
        }
      }

      // Flush any live events buffered while replay query was in-flight
      for (const bufferedPayload of clientState.buffer) {
        if (bufferedPayload.type === 'ball') {
          if (bufferedPayload.seq > clientState.lastSentSeq) {
            ws.send(JSON.stringify(bufferedPayload));
            clientState.lastSentSeq = bufferedPayload.seq;
          }
        } else {
          ws.send(JSON.stringify(bufferedPayload));
        }
      }
      clientState.buffer = [];
      clientState.ready = true;
    } catch (err) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'error', message: 'Failed to initialize stream' }));
      }
    }
  }

  broadcastBall(matchId, ball, scoreboard) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const payload = {
      type: 'ball',
      matchId,
      seq: ball.seq,
      replay: false,
      ball,
      scoreboard
    };
    const serialized = JSON.stringify(payload);

    for (const client of room) {
      if (client.ws.readyState !== 1) continue;
      if (!client.ready) {
        client.buffer.push(payload);
        continue;
      }
      if (ball.seq > client.lastSentSeq) {
        client.ws.send(serialized);
        client.lastSentSeq = ball.seq;
      }
    }
  }

  broadcastEvent(matchId, payload) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify({ ...payload, matchId });

    for (const client of room) {
      if (client.ws.readyState !== 1) continue;
      if (!client.ready) {
        client.buffer.push({ ...payload, matchId });
        continue;
      }
      client.ws.send(serialized);
    }
  }

  getClientCount(matchId) {
    if (matchId) {
      return this.rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  close() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    if (this.wss) {
      for (const ws of this.wss.clients) {
        ws.terminate();
      }
      this.wss.close();
      this.wss = null;
    }
    this.rooms.clear();
  }
}

export const wsHub = new MatchWebSocketHub();
