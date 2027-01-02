import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fail } from '../platform/auth';

type PendingReq = {
  resolve: (val: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
};

let worker: ChildProcessWithoutNullStreams | null = null;
let nextId = 1;
const pending = new Map<number, PendingReq>();
const staticOpCache = new Map<string, any>();

function killWorker(reason?: string) {
  const proc = worker;
  worker = null;
  if (proc) {
    try {
      proc.kill();
    } catch {
      // already exited
    }
  }
  if (pending.size > 0) {
    const err = new Error(reason || 'Python autonomous agent worker restarted');
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    pending.clear();
  }
}

function ensureWorker(): ChildProcessWithoutNullStreams {
  if (worker && !worker.killed && worker.exitCode === null) return worker;

  const executable =
    process.env.AFRICORE_PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
  const scriptPath = join(__dirname, '..', '..', 'engines', 'agent', 'runtime.py');

  const proc = spawn(executable, ['-I', scriptPath, '--server'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  // Never keep Node process / test runner alive when idle
  proc.unref();
  (proc.stdout as any)?.unref?.();
  (proc.stderr as any)?.unref?.();
  (proc.stdin as any)?.unref?.();

  let stderrBuf = '';
  proc.stderr.on('data', (chunk: Buffer) => {
    stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-600);
  });

  const rl = createInterface({ input: proc.stdout });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    try {
      const msg = JSON.parse(line);
      const id = Number(msg?.id);
      const req = pending.get(id);
      if (!req) return;
      pending.delete(id);
      clearTimeout(req.timer);
      if (msg.ok === false) {
        req.reject(new Error(String(msg.error || 'Python agent worker error')));
      } else {
        req.resolve(msg.result);
      }
    } catch {
      // ignore malformed diagnostic lines
    }
  });

  proc.once('error', (err) => {
    if (worker === proc) killWorker('Python autonomous agent runtime unavailable: ' + err.message);
  });
  proc.once('exit', (code) => {
    if (worker === proc) {
      killWorker(
        'Python autonomous agent runtime exited (' +
          String(code) +
          ')' +
          (stderrBuf ? ': ' + stderrBuf.slice(0, 220) : ''),
      );
    }
  });

  worker = proc;
  return proc;
}

process.once('exit', () => killWorker());

/**
 * Invokes the AfriCore Python Autonomous Agent engine (`engines/agent/runtime.py`)
 * over a persistent isolated (`-I --server`) NDJSON stdio worker (~1-3ms per call vs ~200ms cold spawn).
 */
export async function runPythonAgent<T = any>(payload: Record<string, unknown>): Promise<T> {
  // Pure immutable catalog lookup — cache in-process for instant 0ms response
  if (payload.op === 'list_tools' && typeof payload.workspace_kind === 'string') {
    const cacheKey = `list_tools:${payload.workspace_kind}`;
    const hit = staticOpCache.get(cacheKey);
    if (hit) return structuredClone(hit) as T;
    const fresh = await sendToWorker<T>(payload);
    staticOpCache.set(cacheKey, fresh);
    return structuredClone(fresh) as T;
  }
  return sendToWorker<T>(payload);
}

async function sendToWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const proc = ensureWorker();
  const id = nextId++;
  const line = JSON.stringify({ id, payload }) + '\n';

  const result = await new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      killWorker('Python autonomous agent worker timed out after 15s');
      reject(new Error('Python autonomous agent worker timed out'));
    }, 15_000);
    timer.unref?.();

    pending.set(id, { resolve, reject, timer });
    proc.stdin.write(line, (err) => {
      if (err) {
        pending.delete(id);
        clearTimeout(timer);
        killWorker('Python autonomous agent input could not be sent: ' + err.message);
        reject(new Error('Python autonomous agent input could not be sent'));
      }
    });
  });

  if (typeof result?.error === 'string' && result.error.length <= 300) {
    fail(400, result.error);
  }
  return result as T;
}
