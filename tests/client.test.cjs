const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/api/client.js'), 'utf8');
const modulePromise = import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const auth = n => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, accessTokenExpiresIn: 1800, user: { id: 1, role: 'ADMIN' } });
const ok = data => ({ ok: true, status: 200, json: async () => ({ success: true, data }) });
const failure = (status, message = '요청 실패') => ({ ok: false, status, json: async () => ({ success: false, message }) });
async function setup(handler, initial = { ...auth(1), accessTokenExpiresAt: 20000 }) {
  let state = initial;
  const calls = [];
  const { createApiClient } = await modulePromise;
  const client = createApiClient({ getSession: () => state, saveSession: next => { state = { ...state, ...next }; }, clearSession: () => { state = null; }, now: () => 10000,
    fetchImpl: async (url, options) => { const call = { path: new URL(url).pathname, url, ...options }; calls.push(call); return handler(call, calls.length); } });
  return { client, calls, state: () => state };
}

test('login sends credentials without Authorization and stores server tokens, user and expiry', async () => {
  const t = await setup(() => ok(auth(2)), null);
  await t.client.login('student@hansung.ac.kr', 'test-only');
  assert.deepEqual(JSON.parse(t.calls[0].body), { email: 'student@hansung.ac.kr', password: 'test-only' });
  assert.equal(t.calls[0].headers.Authorization, undefined);
  assert.equal(t.state().accessToken, 'access-2');
  assert.equal(t.state().accessTokenExpiresAt, 1810000);
  assert.equal(t.state().user.role, 'ADMIN');
});

test('401 refreshes once and retries the same method, body and query with the new bearer token', async () => {
  const t = await setup((call, n) => n === 1 ? failure(401) : n === 2 ? ok(auth(2)) : ok({ id: 7 }));
  assert.deepEqual(await t.client.request('/api/v1/admin/example', { method: 'POST', body: { id: 7 }, params: { q: 'a b', page: 0 } }), { id: 7 });
  assert.equal(t.calls[1].path, '/api/v1/auth/token/refresh');
  assert.deepEqual(JSON.parse(t.calls[1].body), { refreshToken: 'refresh-1' });
  assert.equal(t.calls[2].headers.Authorization, 'Bearer access-2');
  assert.equal(t.calls[2].url, t.calls[0].url);
  assert.equal(t.calls[2].body, t.calls[0].body);
  assert.equal(t.calls[2].method, 'POST');
});

test('expired token and concurrent requests share one refresh before sending requests', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const t = await setup(async call => {
    if (call.path.endsWith('/refresh')) { await gate; return ok(auth(2)); }
    return ok(null);
  }, { ...auth(1), accessTokenExpiresAt: 9999 });
  const a = t.client.request('/one'), b = t.client.request('/two');
  release(); await Promise.all([a, b]);
  assert.equal(t.calls.filter(call => call.path.endsWith('/refresh')).length, 1);
  assert.ok(t.calls.slice(1).every(call => call.headers.Authorization === 'Bearer access-2'));
});

test('refresh failure clears login and propagates the server message', async () => {
  const t = await setup(call => call.path.endsWith('/refresh') ? failure(401, '다시 로그인해 주세요.') : failure(401));
  await assert.rejects(t.client.request('/private'), /다시 로그인해 주세요/);
  assert.equal(t.state(), null);
  assert.equal(t.calls.length, 2);
});

test('a second 401 stops retrying and logs out', async () => {
  const t = await setup(call => call.path.endsWith('/refresh') ? ok(auth(2)) : failure(401));
  await assert.rejects(t.client.request('/private'));
  assert.equal(t.calls.length, 3);
  assert.equal(t.state(), null);
});

test('403 surfaces message without refreshing or clearing session', async () => {
  const t = await setup(() => failure(403, '권한이 없습니다.'));
  await assert.rejects(t.client.request('/private'), /권한이 없습니다/);
  assert.equal(t.calls.length, 1);
  assert.ok(t.state().accessToken);
});

test('logout uses rotated refresh token and optional push token then clears state', async () => {
  const t = await setup(call => call.path.endsWith('/refresh') ? ok(auth(2)) : ok(null), { ...auth(1), accessTokenExpiresAt: 0, pushToken: 'test-device' });
  await t.client.logout();
  assert.deepEqual(JSON.parse(t.calls[1].body), { refreshToken: 'refresh-2', pushToken: 'test-device' });
  assert.equal(t.state(), null);
});

test('logout clears local session even on network failure', async () => {
  const t = await setup(() => { throw new Error('offline'); });
  await t.client.logout();
  assert.equal(t.state(), null);
});

test('logout does not wait forever when the server never answers', async () => {
  const t = await setup(() => new Promise(() => {}));
  const started = Date.now();
  await t.client.logout();
  assert.equal(t.state(), null);
  assert.ok(Date.now() - started < 5000);
});

test('a screen still marked signed in without a token is sent back to login', async () => {
  const t = await setup(() => ok({}), { user: { id: 1 } });
  await assert.rejects(t.client.request('/private'), /다시 로그인/);
  assert.equal(t.state(), null);
});

for (const failureKind of ['network', 500, 503]) {
  test(`refresh failure (${failureKind}) preserves login and the next request retries refresh`, async () => {
    const cause = new Error('Network request failed');
    const t = await setup((call, n) => {
      if (n === 1) {
        if (failureKind === 'network') throw cause;
        return failure(failureKind);
      }
      return call.path.endsWith('/refresh') ? ok(auth(2)) : ok({ id: 7 });
    }, { ...auth(1), accessTokenExpiresAt: 0 });
    await assert.rejects(t.client.request('/private'), error => {
      if (failureKind === 'network') {
        assert.equal(error.network, true);
        assert.equal(error.cause, cause);
      } else assert.equal(error.status, failureKind);
      return true;
    });
    assert.equal(t.state().accessToken, 'access-1');
    assert.equal(t.state().refreshToken, 'refresh-1');
    assert.deepEqual(await t.client.request('/private'), { id: 7 });
    assert.equal(t.calls.filter(call => call.path.endsWith('/refresh')).length, 2);
    assert.equal(t.calls[2].headers.Authorization, 'Bearer access-2');
  });
}

for (const status of [400, 401]) {
  test(`refresh rejection (${status}) clears the expired session`, async () => {
    const t = await setup(() => failure(status), { ...auth(1), accessTokenExpiresAt: 0 });
    await assert.rejects(t.client.request('/private'), { status });
    assert.equal(t.state(), null);
    assert.equal(t.calls.length, 1);
  });
}

test('a missing refresh token clears the expired session without sending a request', async () => {
  const t = await setup(() => assert.fail('unexpected request'), { ...auth(1), refreshToken: null, accessTokenExpiresAt: 0 });
  await assert.rejects(t.client.request('/private'), { status: 401 });
  assert.equal(t.state(), null);
  assert.equal(t.calls.length, 0);
});

test('an in-flight refresh cannot restore a cleared session', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const t = await setup(async () => { await gate; return ok(auth(2)); }, { ...auth(1), accessTokenExpiresAt: 0 });
  const request = t.client.request('/private');
  t.client.invalidate(); release();
  await assert.rejects(request, /로그인 상태가 변경/);
  assert.equal(t.state(), null);
});

test('multipart request keeps FormData and lets fetch supply the boundary', async () => {
  const t = await setup(() => ok(null));
  const body = new FormData(); body.append('name', 'sample');
  await t.client.request('/upload', { method: 'POST', body });
  assert.equal(t.calls[0].body, body);
  assert.equal(t.calls[0].headers['Content-Type'], undefined);
});

test('signup submits the student ID with its new bearer and saves the returned user', async () => {
  const pending = { id: 1, role: 'STUDENT', approval: 'PENDING' };
  const t = await setup((call, n) => n === 1 ? ok(auth(2)) : ok(pending), null);
  await t.client.signup({ email: 'student@hansung.ac.kr', code: '123456', password: 'test-only' }, send => {
    assert.equal(t.state(), null);
    return send('/api/v1/users/me/student-id', { method: 'POST', body: new FormData() });
  });
  assert.equal(t.calls[0].path, '/api/v1/auth/signup');
  assert.equal(t.calls[1].headers.Authorization, 'Bearer access-2');
  assert.deepEqual(t.state().user, pending);
});

test('signup keeps the account session when the subsequent ID upload fails', async () => {
  const t = await setup(() => ok(auth(2)), null);
  const error = new Error('upload failed');
  await assert.rejects(t.client.signup({}, () => { throw error; }), error);
  assert.equal(t.state().accessToken, 'access-2');
});

test('staff signup sends staff fields and saves tokens without a student-ID upload', async () => {
  const user = { id: 27, role: 'STAFF', approval: 'PENDING', department: '기자재실' };
  const t = await setup(() => ok({ ...auth(2), user }), null);
  const body = { email: 'staff@example.test', code: '123456', password: 'test-only', name: '직원', department: user.department };
  await t.client.signupStaff(body);
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].path, '/api/v1/auth/signup/staff');
  assert.equal(t.calls[0].headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(t.calls[0].body), body);
  assert.deepEqual(t.state().user, user);
});

test('approval can refresh an unexpired staff session and subsequent requests use the admin token', async () => {
  const user = { id: 1, role: 'STAFF', approval: 'PENDING' };
  const t = await setup(call => call.path.endsWith('/refresh') ? ok(auth(2)) : ok(null), { ...auth(1), user, accessTokenExpiresAt: 999999 });
  await Promise.all([t.client.refresh(), t.client.refresh()]);
  assert.equal(t.calls.length, 1);
  assert.deepEqual(JSON.parse(t.calls[0].body), { refreshToken: 'refresh-1' });
  assert.equal(t.state().user.role, 'ADMIN');
  await t.client.request('/api/v1/admin/summary');
  assert.equal(t.calls[1].headers.Authorization, 'Bearer access-2');
});
