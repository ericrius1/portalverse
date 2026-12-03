import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWalkPlan } from '../packages/core/src/walk/walkPaths.ts';
import { walkSettings } from '../packages/core/src/walk/walkSettings.ts';

test('the export CLI can plan its default lap under Node', () => {
  const plan = buildWalkPlan(walkSettings());
  assert.deepEqual(plan.segments.map(s => s.id), ['jp-jungle-path', 'jp-relay']);
  assert.ok(Number.isFinite(plan.totalDistance) && plan.totalDistance > 0);
  assert.ok(Number.isInteger(plan.totalFrames) && plan.totalFrames > 0);
});
