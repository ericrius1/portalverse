import { link, lstat, mkdir, realpath } from 'node:fs/promises';
import { dirname, join, parse, resolve, sep } from 'node:path';

/** Reject symlinks along the output path before creating directories or starting an encoder. */
export async function walkOutput(root: string, filename: string) {
  const out = join(await realpath(root), 'out');
  const file = resolve(out, filename);
  if (!file.startsWith(out + sep)) throw new Error('Output must be inside out/');
  let current = out;
  for (const part of ['', ...filename.split('/')]) {
    current = join(current, part);
    const stat = await lstat(current).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err;
      return null;
    });
    if (stat?.isSymbolicLink()) throw new Error('Choose an output path without symlinks');
  }
  await mkdir(dirname(file), { recursive: true });
  return file;
}

/** Publish a finished movie in its own directory without racing other exporters. */
export async function publishWalkOutput(movie: string, requested: string) {
  const { dir, name, ext } = parse(requested);
  const suffix = /-(\d+)$/.exec(name);
  const stem = suffix ? name.slice(0, suffix.index) : name;
  let version = suffix ? BigInt(suffix[1]) + 1n : 2n;
  let candidate = requested;
  for (;;) {
    try {
      // A hard link makes the complete movie visible atomically and fails if the name is taken.
      await link(movie, candidate);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const number = String(version++).padStart(suffix?.[1].length ?? 0, '0');
    candidate = join(dir, `${stem}-${number}${ext}`);
  }
}
