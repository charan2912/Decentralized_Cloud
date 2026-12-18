import test from 'node:test';
import assert from 'node:assert/strict';
import { getServicePlan } from './start-dev.js';

test('skips optional services when they are unavailable', () => {
  const plan = getServicePlan({ hardhatPortAvailable: false, redisAvailable: false });

  assert.equal(plan.startHardhatNode, false);
  assert.equal(plan.startRedis, false);
});

test('starts optional services when they are available', () => {
  const plan = getServicePlan({ hardhatPortAvailable: true, redisAvailable: true });

  assert.equal(plan.startHardhatNode, true);
  assert.equal(plan.startRedis, true);
});
