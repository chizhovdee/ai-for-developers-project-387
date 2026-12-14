import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';

const projectRoot = path.resolve(import.meta.dirname, '../..');

function waitForServer(child: ChildProcessWithoutNullStreams): Promise<string> {
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-16_384);
    });
  }
  const lines = createInterface({ input: child.stdout });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Server did not start within 10 seconds:\n${output}`));
    }, 10_000);
    function cleanup() {
      clearTimeout(timer);
      child.off('error', onError);
      child.off('exit', onExit);
      lines.close();
    }
    function onError(error: Error) {
      cleanup();
      reject(error);
    }
    function onExit(code: number | null, signal: NodeJS.Signals | null) {
      cleanup();
      reject(new Error(`Server exited before readiness (${signal ?? code}):\n${output}`));
    }
    child.once('error', onError);
    child.once('exit', onExit);
    lines.on('line', (line) => {
      const address = line.match(/"msg":"Server listening at (http:\/\/127\.0\.0\.1:\d+)"/)?.[1];
      if (address) {
        cleanup();
        resolve(address);
      }
    });
  });
}

async function stopServer(child: ChildProcessWithoutNullStreams) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve, reject) => {
    const forceTimer = setTimeout(() => child.kill('SIGKILL'), 3_000);
    const timeout = setTimeout(() => {
      child.off('exit', onExit);
      reject(new Error('Server did not exit after SIGKILL'));
    }, 6_000);
    function onExit() {
      clearTimeout(forceTimer);
      clearTimeout(timeout);
      resolve();
    }
    child.once('exit', onExit);
    child.kill('SIGTERM');
  });
}

export async function startProduction(
  databasePath: string,
  now?: string,
  insertGate?: string,
  cancellationGate?: string,
  writerGate?: { path: string; operation: 'booking' | 'delete' },
) {
  const child = spawn(
    process.execPath,
    [
      ...(insertGate ? ['--import', './tests/helpers/insert-gate.mjs'] : []),
      ...(cancellationGate ? ['--import', './tests/helpers/cancellation-gate.mjs'] : []),
      ...(writerGate ? ['--import', './tests/helpers/writer-gate.mjs'] : []),
      ...(now ? ['tests/helpers/clock-server.mjs', now] : ['apps/backend/dist/server.js']),
    ],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '0',
        DATABASE_PATH: databasePath,
        ...(insertGate ? { TEST_INSERT_GATE: insertGate } : {}),
        ...(cancellationGate ? { TEST_CANCELLATION_GATE: cancellationGate } : {}),
        ...(writerGate
          ? { TEST_WRITER_GATE: writerGate.path, TEST_WRITER_OPERATION: writerGate.operation }
          : {}),
      },
      stdio: 'pipe',
    },
  );
  child.stdin.end();
  try {
    return { address: await waitForServer(child), stop: () => stopServer(child) };
  } catch (error) {
    await stopServer(child);
    throw error;
  }
}
