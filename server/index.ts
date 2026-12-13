import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage } from '../src/shared/protocol.ts';
import { GAME_VERSION } from '../src/shared/version.ts';
import { MatchAnalyticsLogger } from './analytics.ts';
import { RoomManager } from './roomManager.ts';

const PORT = Number(process.env.PORT ?? 3001) || 3001;
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const HEARTBEAT_INTERVAL_MS = 15_000;
const STALE_CLIENT_MS = 35_000;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const analyticsLogger = new MatchAnalyticsLogger();
const roomManager = new RoomManager(analyticsLogger);
const socketLastSeen = new WeakMap<WebSocket, number>();

function parseRequestUrl(req: http.IncomingMessage): URL | null {
  try {
    const rawHost = typeof req.headers.host === 'string' && req.headers.host.trim() ? req.headers.host.trim() : 'localhost';
    return new URL(req.url ?? '/', `http://${rawHost}`);
  } catch {
    return null;
  }
}

function sendStaticFile(res: http.ServerResponse, filePath: string): void {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  });
  stream.pipe(res);
}

function sendCorsJsonEndpoint(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  buildPayload: () => unknown,
): void {
  const corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {
      ...corsHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('Method Not Allowed');
    return;
  }
  res.writeHead(200, {
    ...corsHeaders,
    'Content-Type': 'application/json; charset=utf-8',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(JSON.stringify(buildPayload()));
}

const server = http.createServer((req, res) => {
  const url = parseRequestUrl(req);
  if (!url) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (url.pathname === '/healthz') {
    sendCorsJsonEndpoint(req, res, () => ({
      ok: true,
      rooms: roomManager.getRoomCount(),
      uptimeSec: Math.round(process.uptime()),
      version: GAME_VERSION,
    }));
    return;
  }

  if (url.pathname === '/analytics') {
    sendCorsJsonEndpoint(req, res, () => analyticsLogger.getSummary());
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Sike-Kar WebSocket server running. Build client with `npm run build` to serve static files.');
    return;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (decodedPath.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relativePath);
  if (resolved !== DIST_DIR && !resolved.startsWith(`${DIST_DIR}${path.sep}`)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (!err && stats.isFile()) {
      sendStaticFile(res, resolved);
      return;
    }

    const indexHtml = path.join(DIST_DIR, 'index.html');
    fs.stat(indexHtml, (indexErr, indexStats) => {
      if (!indexErr && indexStats.isFile()) {
        sendStaticFile(res, indexHtml);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    });
  });
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 16 * 1024,
});

server.on('upgrade', (req, socket, head) => {
  const url = parseRequestUrl(req);
  if (!url || url.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  socketLastSeen.set(ws, Date.now());

  ws.on('pong', () => {
    socketLastSeen.set(ws, Date.now());
  });

  ws.on('message', (data) => {
    socketLastSeen.set(ws, Date.now());
    let parsed: unknown;
    try {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      parsed = JSON.parse(text);
    } catch {
      if (ws.readyState === ws.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'BAD_REQUEST',
            message: 'Malformed JSON payload.',
          }),
        );
      }
      return;
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof (parsed as { type?: unknown }).type !== 'string'
    ) {
      if (ws.readyState === ws.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'BAD_REQUEST',
            message: 'Missing message type.',
          }),
        );
      }
      return;
    }

    roomManager.handleMessage(ws, parsed as ClientMessage);
  });

  ws.on('close', () => {
    roomManager.handleDisconnect(ws);
  });

  ws.on('error', () => {
    roomManager.handleDisconnect(ws);
  });
});

const heartbeatTimer = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    const lastSeen = socketLastSeen.get(ws) ?? now;
    if (now - lastSeen > STALE_CLIENT_MS) {
      ws.terminate();
      continue;
    }
    if (ws.readyState === ws.OPEN) {
      ws.ping();
    }
  }
}, HEARTBEAT_INTERVAL_MS);

function shutdown(): void {
  clearInterval(heartbeatTimer);
  roomManager.disposeAll();
  for (const ws of wss.clients) {
    ws.terminate();
  }
  wss.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[sike-kar-server] ${GAME_VERSION} listening on http://0.0.0.0:${PORT} (ws: /ws, health: /healthz, analytics: /analytics)`,
  );
});
