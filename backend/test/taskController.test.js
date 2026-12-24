import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTask,
  executeResearchTaskInBackground,
  getTask,
  listTasks,
} from '../src/controllers/taskController.js';

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function taskModel({ recentTask = null, saveError = null } = {}) {
  const calls = { findOne: [], saved: [], updates: [], findById: [], find: [] };
  return {
    calls,
    TaskModel: class {
      constructor(data) {
        Object.assign(this, data);
        this._id = 'task-1';
        this.createdAt = new Date('2026-01-01T00:00:00.000Z');
      }
      async save() {
        calls.saved.push(this);
        if (saveError) throw saveError;
      }
      static async findOne(query) {
        calls.findOne.push(query);
        return recentTask;
      }
      static async findById(id) {
        calls.findById.push(id);
        return null;
      }
      static find() {
        calls.find.push(true);
        return { sort: async (sort) => ({ sort }) };
      }
      static async findByIdAndUpdate(id, update, options) {
        calls.updates.push({ id, update, options });
        return update.status === 'processing' ? { company: 'Acme' } : null;
      }
    },
  };
}

test('createTask trims the company and persists a pending task before returning 202', async () => {
  const model = taskModel();
  const res = response();
  await createTask({ body: { company: '  Acme  ' } }, res, {
    TaskModel: model.TaskModel,
    getGraph: () => ({ invoke: async () => ({}) }),
  });

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.data.company, 'Acme');
  assert.equal(res.body.data.status, 'pending');
  assert.equal(model.calls.saved.length, 1);
});

for (const company of [undefined, '', '   ', 42, null]) {
  test(`createTask rejects invalid company input (${String(company)}) without persistence`, async () => {
    const model = taskModel();
    const res = response();
    await createTask({ body: { company } }, res, { TaskModel: model.TaskModel });
    assert.equal(res.statusCode, 400);
    assert.equal(model.calls.saved.length, 0);
    assert.equal(model.calls.findOne.length, 0);
  });
}

test('createTask returns a recent completed match without creating another task', async () => {
  const cached = { _id: 'cached-1', company: 'Acme', status: 'completed' };
  const model = taskModel({ recentTask: cached });
  const res = response();
  await createTask({ body: { company: 'acme' } }, res, { TaskModel: model.TaskModel });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data, cached);
  assert.equal(model.calls.saved.length, 0);
});

test('createTask reports persistence failures as 500', async () => {
  const model = taskModel({ saveError: new Error('database unavailable') });
  const res = response();
  await createTask({ body: { company: 'Acme' } }, res, { TaskModel: model.TaskModel });
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.success, false);
});

test('getTask returns a task when it exists and 404 when it does not', async () => {
  const found = { _id: 'task-1' };
  const model = taskModel();
  model.TaskModel.findById = async (id) => id === 'task-1' ? found : null;
  const ok = response();
  await getTask({ params: { id: 'task-1' } }, ok, { TaskModel: model.TaskModel });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.data, found);

  const missing = response();
  await getTask({ params: { id: 'missing' } }, missing, { TaskModel: model.TaskModel });
  assert.equal(missing.statusCode, 404);
});

test('listTasks returns the newest-first projected task query', async () => {
  const listed = [{ _id: 'task-1' }];
  const model = taskModel();
  model.TaskModel.find = (_filter, projection) => ({
    sort: async (sort) => {
      assert.deepEqual(sort, { createdAt: -1 });
      assert.equal(projection.company, 1);
      return listed;
    },
  });
  const res = response();
  await listTasks({}, res, { TaskModel: model.TaskModel });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data, listed);
});

test('background execution records processing and completed outputs', async () => {
  const model = taskModel();
  const output = { ticker: 'ACME', research: { facts: 1 }, errors: [] };
  await executeResearchTaskInBackground('task-1', {
    TaskModel: model.TaskModel,
    getGraph: () => ({ invoke: async () => output }),
  });
  assert.deepEqual(model.calls.updates.map(({ update }) => update.status), ['processing', 'completed']);
  assert.equal(model.calls.updates[1].update.ticker, 'ACME');
});

test('background execution records a failed task and error message', async () => {
  const model = taskModel();
  await executeResearchTaskInBackground('task-1', {
    TaskModel: model.TaskModel,
    getGraph: () => ({ invoke: async () => { throw new Error('graph failed'); } }),
  });
  assert.deepEqual(model.calls.updates.map(({ update }) => update.status), ['processing', 'failed']);
  assert.equal(model.calls.updates[1].update.error, 'graph failed');
});
