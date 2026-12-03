import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { publishWalkOutput, walkOutput } from '../../../../../scripts/walkExportFiles';
import { isLocalRequest } from '../../../../../scripts/walkExportServer';

it('accepts only loopback export requests with a local host and matching origin', () => {
  for (const remote of ['127.0.0.1','::1','::ffff:127.0.0.1']) {
    expect(isLocalRequest(remote,'localhost:5183','http://localhost:5183')).toBe(true);
    expect(isLocalRequest(remote,'[::1]:5183',undefined)).toBe(true);
  }
  expect(isLocalRequest('192.168.1.5','localhost',undefined)).toBe(false);
  expect(isLocalRequest('127.0.0.1','example.com',undefined)).toBe(false);
  expect(isLocalRequest('127.0.0.1','localhost','http://example.com')).toBe(false);
  expect(isLocalRequest('127.0.0.1','localhost:5183','http://localhost:8080')).toBe(false);
});

it('confines movies to out/ including existing symbolic links', async () => {
  const root = await mkdtemp(join(tmpdir(),'walk-output-'));
  try {
    const safe = await walkOutput(root,'showreel/jungle.mp4');
    expect(safe.endsWith('/out/showreel/jungle.mp4')).toBe(true);
    await mkdir(join(root,'elsewhere'));
    await symlink(join(root,'elsewhere'),join(root,'out','link'));
    await expect(walkOutput(root,'link/clip.mp4')).rejects.toThrow('symlink');
    await expect(walkOutput(root,'../clip.mp4')).rejects.toThrow('inside out');
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});

it('gives concurrent exports distinct filenames and keeps every original movie intact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'walk-versions-'));
  try {
    const requested = await walkOutput(root, 'reels/walk-3x.mp4');
    const dir = dirname(requested);
    const movies = ['first', 'second', 'third'].map(name => join(dir, name));
    for (const movie of movies) await writeFile(movie, movie);
    expect(await publishWalkOutput(movies[0], requested)).toBe(requested);
    const versions = await Promise.all(movies.slice(1).map(movie => publishWalkOutput(movie, requested)));
    expect(new Set(versions)).toEqual(new Set([join(dir, 'walk-3x-2.mp4'), join(dir, 'walk-3x-3.mp4')]));
    const contents = await Promise.all([requested, ...versions].map(file => readFile(file, 'utf8')));
    expect(contents).toEqual(movies);
    expect(await publishWalkOutput(movies[0], join(dir, 'walk-3x-2.mp4'))).toBe(join(dir, 'walk-3x-4.mp4'));
  } finally {
    await rm(root, {recursive:true, force:true});
  }
});
