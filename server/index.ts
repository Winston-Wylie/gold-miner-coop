import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager } from './roomManager.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function resolveDefaultStaticDir(): string {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const candidateFromDist = resolve(here, '../../client');
  if (existsSync(join(candidateFromDist, 'index.html'))) {
    return candidateFromDist;
  }
  const candidateFromRoot = resolve(process.cwd(), 'dist/client');
  return candidateFromRoot;
}

function getLanAddresses(): string[] {
  const result: string[] = [];
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        result.push(net.address);
      }
    }
  }
  return result;
}

function resolvePublicUrl(): string | null {
  const fromEnv = process.env.PUBLIC_URL?.trim();
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) {
    return fromEnv.replace(/\/+$/, '');
  }
  const tunnelFile = resolve(process.cwd(), '.tmp/cloudflared/current_url.txt');
  if (existsSync(tunnelFile)) {
    const raw = readFileSync(tunnelFile, 'utf8').trim();
    if (/^https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.test(raw)) {
      return raw.replace(/\/+$/, '');
    }
  }
  return null;
}

export interface AppServerOptions {
  port?: number;
  host?: string;
  staticDir?: string;
}

export interface AppServerInstance {
  port: number;
  roomManager: RoomManager;
  close: () => Promise<void>;
}

export async function createAppServer(
  options: AppServerOptions = {}
): Promise<AppServerInstance> {
  const port = options.port ?? Number(process.env.PORT || 3000);
  const host = options.host ?? '0.0.0.0';
  const staticDir = resolve(options.staticDir ?? resolveDefaultStaticDir());
  const roomManager = new RoomManager();

  const handleHttp = (req: IncomingMessage, res: ServerResponse): void => {
    const rawUrl = req.url ?? '/';
    const urlPath = rawUrl.split('?')[0];

    if (urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: roomManager.getRoomCount(),
          timestamp: Date.now(),
        })
      );
      return;
    }

    if (urlPath === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          publicUrl: resolvePublicUrl(),
        })
      );
      return;
    }

    if (!existsSync(staticDir)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Gold Miner Co-op WebSocket Server running. Build client first for static UI.');
      return;
    }

    const safeRelPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const candidate = resolve(staticDir, safeRelPath);

    let targetFile = candidate;
    const insideStatic = candidate === staticDir || candidate.startsWith(`${staticDir}/`);
    if (!insideStatic || !existsSync(targetFile) || statSync(targetFile).isDirectory()) {
      targetFile = join(staticDir, 'index.html');
    }

    if (!existsSync(targetFile)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const body = readFileSync(targetFile);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(body);
  };

  const httpServer = createServer(handleHttp);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url ?? '/').split('?')[0];
    if (urlPath !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let isAlive = true;
    ws.on('pong', () => {
      isAlive = true;
    });
    (ws as unknown as { __aliveCheck?: () => boolean }).__aliveCheck = () => {
      if (!isAlive) return false;
      isAlive = false;
      ws.ping();
      return true;
    };

    ws.on('message', (data) => {
      roomManager.handleMessage(ws, data.toString());
    });
    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });
    ws.on('error', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  const wsHeartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const check = (client as unknown as { __aliveCheck?: () => boolean }).__aliveCheck;
      if (check && !check()) {
        client.terminate();
      }
    }
  }, 20_000);

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once('error', rejectListen);
    httpServer.listen(port, host, () => {
      httpServer.off('error', rejectListen);
      resolveListen();
    });
  });

  const addr = httpServer.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    port: boundPort,
    roomManager,
    close: async () => {
      clearInterval(wsHeartbeat);
      roomManager.dispose();
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolveClose) => wss.close(() => resolveClose()));
      await new Promise<void>((resolveHttp) => httpServer.close(() => resolveHttp()));
    },
  };
}

const isMainEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainEntry) {
  createAppServer()
    .then((server) => {
      console.log(`Gold Miner Co-op server listening on http://localhost:${server.port}`);
      const lans = getLanAddresses();
      for (const ip of lans) {
        console.log(`LAN invite URL: http://${ip}:${server.port}`);
      }
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
