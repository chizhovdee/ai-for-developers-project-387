import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');

async function readTree(directory: string): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();

  async function visit(relativePath: string) {
    const entries = await readdir(path.join(directory, relativePath), { withFileTypes: true });

    for (const entry of entries) {
      const filePath = path.join(relativePath, entry.name);

      if (entry.isDirectory()) {
        await visit(filePath);
      } else if (entry.isFile()) {
        files.set(filePath, await readFile(path.join(directory, filePath)));
      } else {
        throw new Error(`Unexpected non-regular generated file: ${filePath}`);
      }
    }
  }

  try {
    await visit('');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  return files;
}

function run(packageName: string, command: string[]) {
  const result = spawnSync('pnpm', ['--filter', packageName, 'exec', ...command], {
    cwd: projectRoot,
    stdio: 'inherit',
    timeout: 60_000,
    killSignal: 'SIGKILL',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`Generation failed for ${packageName} (${result.signal ?? result.status})`);
  }
}

const temporaryDirectory = await mkdtemp(path.join(projectRoot, '.codegen-check-'));

try {
  const contractOutput = path.join(temporaryDirectory, 'contract');
  const clientOutput = path.join(temporaryDirectory, 'client');

  run('@calendar/api-contract', [
    'tsp',
    'compile',
    '.',
    '--option',
    `@typespec/openapi3.emitter-output-dir=${contractOutput}`,
  ]);
  run('@calendar/api-client', [
    'openapi-ts',
    '--input',
    path.join(contractOutput, 'openapi.json'),
    '--output',
    clientOutput,
  ]);

  const differences: string[] = [];

  for (const [source, generated] of [
    ['packages/api-contract/generated', contractOutput],
    ['packages/api-client/src/generated', clientOutput],
  ] as const) {
    const actual = await readTree(path.join(projectRoot, source));
    const expected = await readTree(generated);

    if (expected.size === 0) {
      throw new Error(`Generator produced no files for ${source}`);
    }

    for (const file of [...new Set([...actual.keys(), ...expected.keys()])].sort()) {
      const actualContent = actual.get(file);
      const expectedContent = expected.get(file);

      if (!actualContent || !expectedContent || !actualContent.equals(expectedContent)) {
        differences.push(path.join(source, file));
      }
    }
  }

  if (differences.length > 0) {
    throw new Error(
      `Generated files are stale or edited:\n${differences.join('\n')}\nRun mise run generate.`,
    );
  }

  console.log('OpenAPI and SDK are up to date.');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
