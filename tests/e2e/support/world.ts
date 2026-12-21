import { After, AfterAll, Before, BeforeAll, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

setDefaultTimeout(30_000);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const E2E_ROOT = path.resolve(__dirname, '..');

let sharedBrowser: Browser | null = null;

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        reject(new Error('Unable to allocate port'));
      }
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Backend did not become healthy at ${baseUrl} within ${timeoutMs}ms`);
}

function resolvePythonBin(): string {
  const venvPy = path.join(REPO_ROOT, 'backend', '.venv', 'bin', 'python');
  if (fs.existsSync(venvPy)) return venvPy;
  return 'python3';
}

export class CombienWorld extends World {
  baseUrl = '';
  tempDir = '';
  dbPath = '';
  serverProc: ChildProcess | null = null;
  context!: BrowserContext;
  page!: Page;
  externalRequests: string[] = [];

  constructor(options: IWorldOptions) {
    super(options);
  }

  async startBackend(): Promise<void> {
    const port = await getFreePort();
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'combien-e2e-'));
    this.dbPath = path.join(this.tempDir, 'combien.db');

    const py = resolvePythonBin();
    const backendDir = path.join(REPO_ROOT, 'backend');
    const staticDir = path.join(REPO_ROOT, 'frontend', 'dist');

    this.serverProc = spawn(
      py,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(port)],
      {
        cwd: backendDir,
        env: {
          ...process.env,
          COMBIEN_DB_PATH: this.dbPath,
          COMBIEN_STATIC_DIR: staticDir,
          COMBIEN_FIXED_TODAY: '2026-12-20',
        },
        stdio: 'pipe',
      },
    );

    await waitForHealth(this.baseUrl);
  }

  async stopBackend(): Promise<void> {
    if (this.serverProc) {
      this.serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 200));
      if (!this.serverProc.killed) {
        this.serverProc.kill('SIGKILL');
      }
      this.serverProc = null;
    }
    if (this.tempDir && fs.existsSync(this.tempDir)) {
      fs.rmSync(this.tempDir, { recursive: true, force: true });
    }
  }
}

setWorldConstructor(CombienWorld);

BeforeAll(async () => {
  sharedBrowser = await chromium.launch({
    headless: true,
    args: ['--font-render-hinting=none', '--disable-lcd-text'],
  });
});

AfterAll(async () => {
  if (sharedBrowser) {
    await sharedBrowser.close();
    sharedBrowser = null;
  }
});

Before(async function (this: CombienWorld) {
  await this.startBackend();
  if (!sharedBrowser) {
    throw new Error('Browser not initialized');
  }
  this.context = await sharedBrowser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  });
  this.page = await this.context.newPage();
  this.externalRequests = [];

  // Privacy audit: track any request leaving localhost/127.0.0.1
  this.page.on('request', (req) => {
    const url = req.url();
    if (
      url.startsWith('http://') ||
      url.startsWith('https://')
    ) {
      const host = new URL(url).hostname;
      if (host !== '127.0.0.1' && host !== 'localhost') {
        this.externalRequests.push(url);
      }
    }
  });
});

After(async function (this: CombienWorld) {
  if (this.context) {
    await this.context.close();
  }
  await this.stopBackend();
});
