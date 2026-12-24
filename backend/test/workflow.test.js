import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkflow } from '../src/graph/workflow.js';
import { setMockLLM, resetLLM } from '../src/config/llm.js';
import { setMockRedisClient } from '../src/config/redis.js';

const originalFetch = globalThis.fetch;

function installFmpFetch() {
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    calls.push(url);
    let data = [];
    if (url.pathname.endsWith('/search-name')) {
      data = [{ symbol: 'ACME', name: 'Acme Inc', exchangeShortName: 'NASDAQ' }];
    } else if (url.pathname.endsWith('/profile')) {
      data = [{ symbol: 'ACME', companyName: 'Acme Inc', sector: 'Technology', price: 25 }];
    } else if (url.pathname.endsWith('/technical-indicators/rsi')) {
      data = [{ rsi: 55, close: 25, date: '2026-01-01' }];
    } else if (url.pathname.endsWith('/technical-indicators/sma')) {
      data = [{ sma: 20, date: '2026-01-01' }];
    } else if (url.pathname.endsWith('/technical-indicators/adx')) {
      data = [{ adx: 30, date: '2026-01-01' }];
    }
    return { ok: true, status: 200, json: async () => data };
  };
  return calls;
}

function mockLlm(researchDecisions) {
  let researchCall = 0;
  setMockLLM({
    withStructuredOutput(schema) {
      return {
        async invoke() {
          let output;
          if (schema.shape?.isComplete) {
            output = researchDecisions[Math.min(researchCall, researchDecisions.length - 1)];
            researchCall += 1;
          } else {
            throw new Error('Use agent fallback for downstream schema in this routing test');
          }
          return schema.parse(output);
        },
      };
    },
  });
  return () => researchCall;
}

function evaluation(isComplete) {
  return {
    isComplete,
    missingInformation: {
      category: isComplete ? null : 'Income Statement',
      reason: isComplete ? 'Enough evidence' : 'Need financial statements',
    },
    summary: 'Deterministic test summary',
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  setMockRedisClient(null);
  setMockLLM(null);
  resetLLM();
});

test('workflow advances to analysis after four research passes at the hard cap', async () => {
  const fetchCalls = installFmpFetch();
  setMockRedisClient({ status: 'end' });
  const researchCalls = mockLlm([evaluation(false)]);

  const result = await buildWorkflow().invoke({ company: 'Acme', researchIterations: 0, errors: [] });
  assert.equal(researchCalls(), 4);
  assert.equal(result.researchIterations, 4);
  assert.equal(result.research.isComplete, true);
  assert.ok(result.analysis, 'analysis node should run after the research cap');
  assert.ok(fetchCalls.length >= 6, 'ticker, profile, and technical data use mocked fetch');
});

test('workflow advances early when research reports completion', async () => {
  installFmpFetch();
  setMockRedisClient({ status: 'end' });
  const researchCalls = mockLlm([evaluation(true)]);

  const result = await buildWorkflow().invoke({ company: 'Acme', researchIterations: 0, errors: [] });
  assert.equal(researchCalls(), 1);
  assert.equal(result.researchIterations, 1);
  assert.equal(result.research.isComplete, true);
  assert.ok(result.analysis);
});

test('invalid research structured output is rejected and uses the agent fallback', async () => {
  installFmpFetch();
  setMockRedisClient({ status: 'end' });
  setMockLLM({
    withStructuredOutput(schema) {
      return { invoke: async () => schema.parse({ isComplete: 'yes' }) };
    },
  });

  const result = await buildWorkflow().invoke({ company: 'Acme', researchIterations: 0, errors: [] });
  assert.equal(result.research.isComplete, true);
  assert.equal(result.research.researchSummary, 'Fallback summary due to LLM invocation failure.');
  assert.equal(result.researchIterations, 1);
});
