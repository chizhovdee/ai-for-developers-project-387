import { readFile, rm, writeFile } from 'node:fs/promises';

// Synchronization only: callers assert every HTTP result and explicitly own any retry.
export async function holdWriter<T, U>(
  gate: string,
  writer: () => Promise<T>,
  competitor: () => Promise<U>,
): Promise<[T, U]> {
  await Promise.all(
    ['entered', 'release'].map((suffix) => rm(`${gate}.${suffix}`, { force: true })),
  );
  await writeFile(`${gate}.armed`, '');
  const pending = writer();
  try {
    const deadline = Date.now() + 5_000;
    for (;;) {
      try {
        await readFile(`${gate}.entered`);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        if (Date.now() > deadline) throw new Error('Writer did not reach gate');
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }
    // Await the actual competing response before releasing, not a duration guess.
    const blocked = await competitor();
    await writeFile(`${gate}.release`, '');
    return [await pending, blocked];
  } finally {
    await writeFile(`${gate}.release`, '');
    await pending;
    await rm(`${gate}.armed`, { force: true });
  }
}
