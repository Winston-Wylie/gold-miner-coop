import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const localBinary = resolve(projectRoot, '.tmp/cloudflared/cloudflared');
const currentUrlFile = resolve(projectRoot, '.tmp/cloudflared/current_url.txt');

let binaryPath = '';
if (existsSync(localBinary)) {
  binaryPath = localBinary;
} else {
  const probe = spawnSync('which', ['cloudflared'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.trim()) {
    binaryPath = probe.stdout.trim();
  }
}

if (!binaryPath) {
  console.error('未找到 cloudflared。请先下载 macOS arm64 官方二进制到 .tmp/cloudflared/:');
  console.error(
    'mkdir -p .tmp/cloudflared && curl -fSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz -o .tmp/cloudflared/cloudflared.tgz && tar -xzf .tmp/cloudflared/cloudflared.tgz -C .tmp/cloudflared && rm -f .tmp/cloudflared/cloudflared.tgz && chmod +x .tmp/cloudflared/cloudflared'
  );
  process.exit(1);
}

mkdirSync(dirname(currentUrlFile), { recursive: true });
const port = Number(process.env.PORT || 3000);
const urlPattern = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

let activeChild = null;
let shuttingDown = false;
let respawnTimer = null;

function cleanupUrlFile() {
  try {
    rmSync(currentUrlFile, { force: true });
  } catch {
    // Ignore cleanup error
  }
}

function spawnTunnel() {
  if (shuttingDown) return;
  cleanupUrlFile();

  let savedUrl = '';
  let recreating = false;

  const child = spawn(
    binaryPath,
    ['tunnel', '--protocol', 'http2', '--url', `http://127.0.0.1:${port}`],
    { stdio: ['ignore', 'pipe', 'pipe'], shell: false }
  );
  activeChild = child;

  function inspectChunk(chunk) {
    const text = chunk.toString('utf8');
    if (!savedUrl) {
      const match = text.match(urlPattern);
      if (match) {
        savedUrl = match[0];
        try {
          writeFileSync(currentUrlFile, `${savedUrl}\n`, 'utf8');
        } catch {
          // Ignore write error
        }
        console.log(`[tunnel] Live public URL: ${savedUrl}`);
      }
    }

    if (!recreating && text.includes('Unauthorized: Tunnel not found')) {
      recreating = true;
      console.error('[tunnel] Quick Tunnel expired; recreating a fresh tunnel...');
      cleanupUrlFile();
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    }
  }

  child.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    inspectChunk(chunk);
  });

  child.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
    inspectChunk(chunk);
  });

  child.on('exit', (code) => {
    if (activeChild === child) {
      activeChild = null;
    }
    cleanupUrlFile();
    if (shuttingDown) {
      process.exit(code ?? 0);
      return;
    }
    if (respawnTimer) {
      clearTimeout(respawnTimer);
    }
    respawnTimer = setTimeout(() => {
      respawnTimer = null;
      spawnTunnel();
    }, 2000);
  });
}

const shutdown = (signal) => {
  shuttingDown = true;
  if (respawnTimer) {
    clearTimeout(respawnTimer);
    respawnTimer = null;
  }
  cleanupUrlFile();
  if (activeChild && !activeChild.killed) {
    activeChild.kill(signal);
  } else {
    process.exit(0);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

spawnTunnel();
