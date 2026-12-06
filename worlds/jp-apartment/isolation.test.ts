import './physicsTestSetup';
import { readdir, readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { ApartmentPhysics } from './physics';
import { FetchBall } from './ballPhysics';
import { ApartmentNavigation } from './navigation';

it('keeps physics and reset state independent between player instances', () => {
  const a = new ApartmentPhysics(new ApartmentNavigation().collisionBoxes);
  const b = new ApartmentPhysics(new ApartmentNavigation().collisionBoxes);
  const ballA = new FetchBall([], 'ball', undefined, a), ballB = new FetchBall([], 'ball', undefined, b);
  const spawn = ballB.position.clone();
  ballA.takeByPlayer(); ballA.throw(new Vector3(1, .5, 0));
  for (let i = 0; i < 60; i++) { a.step(1 / 60); b.step(1 / 60); }
  expect(ballA.position.distanceTo(spawn)).toBeGreaterThan(1);
  expect(ballB.position.distanceTo(spawn)).toBeLessThan(.03);
  const otherPose = ballB.position.clone();
  ballA.reset(spawn, new Quaternion(), false); a.reset();
  expect(ballB.position).toEqual(otherPose);
  expect(a).not.toBe(b);
  a.dispose(); b.dispose();
});

it('does not use the shared room-event channel', async () => {
  const directory = new URL('.', import.meta.url);
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue;
    const source = await readFile(new URL(name, directory), 'utf8');
    expect(source, name).not.toMatch(/\b(sendRoomEvent|onRoomEvent)\b/);
  }
});
