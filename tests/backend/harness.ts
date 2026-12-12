import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: any;
}

export interface TestServer {
  baseUrl: string;
  port: number;
  engine: any;
  dataRoot: string;
  address: () => { address: string; port: number };
  request: (
    method: string,
    urlPath: string,
    options?: { body?: unknown; headers?: Record<string, string>; timeoutMs?: number }
  ) => Promise<HttpResult>;
  raw: (
    method: string,
    urlPath: string,
    headers?: Record<string, string>,
    body?: string
  ) => Promise<HttpResult>;
  close: () => Promise<void>;
}

/**
 * Starts the real HTTP server against an isolated data root.
 *
 * The engine resolves `.sandboxman` from the process working directory, so each test
 * file switches to its own temporary directory *before* importing `server.ts`.
 * `node --test` runs every file in its own process, which keeps the roots separate.
 */
export async function startTestServer(): Promise<TestServer> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'caprivesands-test-')));
  process.chdir(dir);
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'dist', 'index.html'),
    '<!doctype html><html><body>SPA-SHELL</body></html>'
  );
  process.env.NODE_ENV = 'production';
  delete process.env.HOST;

  const { createSandmanServer } = await import('../../server.ts');
  const { server, engine } = await createSandmanServer({ port: 0 });
  // Derive the bound port from the socket: the server used to report the requested
  // port (0) instead of the bound one.
  const bound = server.address();
  const port = typeof bound === 'object' && bound !== null ? bound.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const request = async (
    method: string,
    urlPath: string,
    options: { body?: unknown; headers?: Record<string, string>; timeoutMs?: number } = {}
  ): Promise<HttpResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
    try {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers ?? {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return {
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        text,
        json,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const raw = async (
    method: string,
    urlPath: string,
    headers: Record<string, string> = {},
    body?: string
  ): Promise<HttpResult> =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, method, path: urlPath, headers },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk as Buffer));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf-8');
            let json: any = null;
            try {
              json = text ? JSON.parse(text) : null;
            } catch {
              json = null;
            }
            resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
          });
        }
      );
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });

  return {
    baseUrl,
    port,
    engine,
    dataRoot: path.join(dir, '.sandboxman'),
    address: () => server.address() as { address: string; port: number },
    request,
    raw,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

export async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 10000,
  intervalMs = 100
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error(`condition not met within ${timeoutMs}ms`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export async function waitForProcessExit(srv: TestServer, pid: number, timeoutMs = 15000) {
  await waitFor(async () => {
    const res = await srv.request('GET', '/api/processes');
    const proc = (res.json?.processes ?? []).find((p: any) => p.pid === pid);
    return !proc || proc.status === 'exited' || proc.status === 'terminated';
  }, timeoutMs);
}

export async function runInBox(
  srv: TestServer,
  boxId: string,
  command: string,
  args: string[]
): Promise<{ pid: number; process: any }> {
  const res = await srv.request('POST', `/api/boxes/${boxId}/run`, { body: { command, args } });
  if (res.status !== 201) {
    throw new Error(`run failed (${res.status}): ${res.text}`);
  }
  return { pid: res.json.process.pid, process: res.json.process };
}

export async function runNodeScript(srv: TestServer, boxId: string, script: string) {
  const { pid, process } = await runInBox(srv, boxId, 'node', ['-e', script]);
  await waitForProcessExit(srv, pid);
  const res = await srv.request('GET', `/api/processes?boxId=${boxId}`);
  const final = (res.json?.processes ?? []).find((p: any) => p.pid === pid) ?? process;
  return { pid, process: final, output: (final.outputTail ?? []).join('\n') };
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Raw request against an arbitrary port, used for servers started by a test. */
export function httpGet(
  port: number,
  urlPath: string,
  headers: Record<string, string> = {}
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'GET', path: urlPath, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk as Buffer));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf-8');
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}
