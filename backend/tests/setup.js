// Supply valid, inert configuration before test modules import application code.
// Each external boundary is mocked by the tests; these values must never be used
// to contact a real service.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/ai-research-agent-test';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.FMP_API_KEY = 'test-fmp-key';
delete process.env.TAVILY_API_KEY;
delete process.env.LLM_PROVIDER;
delete process.env.LLM_API_KEY;
