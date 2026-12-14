import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const directory = await mkdtemp(path.join(os.tmpdir(), 'release-format-'));

// Release Please's markdown uses extra blank lines and star bullets. Keep this
// representative output unformatted: the generator, not Oxfmt, owns this file.
const changelog = `# Changelog

## 0.1.0 (2026-12-13)


### Features

* добавить календарь свободных слотов ([#13](https://github.com/chizhovdee/ai-for-developers-project-386/issues/13))
`;

function check() {
  const result = spawnSync(path.join(projectRoot, 'node_modules/.bin/oxfmt'), ['--check', '.'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  return { status: result.status, output: result.stdout + result.stderr };
}

try {
  await copyFile(path.join(projectRoot, '.oxfmtrc.json'), path.join(directory, '.oxfmtrc.json'));
  await writeFile(path.join(directory, 'CHANGELOG.md'), changelog);
  await writeFile(path.join(directory, 'README.md'), '# Handwritten documentation\n');
  const generated = check();
  assert.equal(generated.status, 0, generated.output);
  assert.equal(await readFile(path.join(directory, 'CHANGELOG.md'), 'utf8'), changelog);

  await writeFile(
    path.join(directory, 'README.md'),
    '# Handwritten documentation\n\n*   bad spacing\n',
  );
  const handwritten = check();
  assert.equal(handwritten.status, 1, handwritten.output);
  assert.match(handwritten.output, /README\.md/);
  assert.doesNotMatch(handwritten.output, /CHANGELOG\.md/);
  console.log('Generated release notes accepted; handwritten Markdown still checked.');
} finally {
  await rm(directory, { recursive: true, force: true });
}
