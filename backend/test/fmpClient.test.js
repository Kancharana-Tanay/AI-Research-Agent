import test from 'node:test';
import assert from 'node:assert/strict';
import { fmpGet } from '../src/services/fmpClient.js';
import { setMockRedisClient } from '../src/config/redis.js';

const originalFetch = globalThis.fetch;

function mockFetch(data) {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => data };
  };
  return () => calls;
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  setMockRedisClient(null);
});

test('FMP request continues when Redis is unavailable', async () => {
  const expected = [{ symbol: 'ACME' }];
  const fetchCalls = mockFetch(expected);
  setMockRedisClient({ status: 'end' });

  assert.deepEqual(await fmpGet('/stable/profile', { symbol: 'ACME' }), expected);
  assert.equal(fetchCalls(), 1);
});

test('FMP request continues when Redis cache read throws', async () => {
  const expected = [{ symbol: 'ACME' }];
  const fetchCalls = mockFetch(expected);
  setMockRedisClient({ status: 'ready', get: async () => { throw new Error('redis read failed'); } });

  assert.deepEqual(await fmpGet('/stable/profile', { symbol: 'ACME' }), expected);
  assert.equal(fetchCalls(), 1);
});

test('FMP response is returned when Redis cache write throws', async () => {
  const expected = [{ symbol: 'ACME' }];
  const fetchCalls = mockFetch(expected);
  setMockRedisClient({
    status: 'ready',
    get: async () => null,
    set: async () => { throw new Error('redis write failed'); },
  });

  assert.deepEqual(await fmpGet('/stable/profile', { symbol: 'ACME' }), expected);
  assert.equal(fetchCalls(), 1);
});
