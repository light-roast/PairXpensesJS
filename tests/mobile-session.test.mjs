import test from 'node:test';
import assert from 'node:assert/strict';

test('parallel Android requests share renewal, and an uncertain payment is never resubmitted', async () => {
    const expiry = seconds => 'test.' + Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + seconds })).toString('base64url') + '.test';
    const fresh = expiry(1200);
    const calls = [];
    const bridge = {
        postMessage(raw) {
            const { method, id } = JSON.parse(raw);
            calls.push(method);
            const token = method === 'login' ? expiry(-60) : fresh;
            queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id, accessToken: token }) }));
        }
    };
    globalThis.window = { PairXpensesSession: bridge };
    globalThis.sessionStorage = { removeItem() {} };
    const { ApiService } = await import('../js/api.js');
    await ApiService.login('local-test', 'test-only');
    let requests = 0;
    globalThis.fetch = async (_, options) => {
        ++requests;
        assert.equal(options.headers.Authorization, 'Bearer ' + fresh);
        return new Response('[]');
    };
    await Promise.all([ApiService.request('/User'), ApiService.request('/Debt/user/3')]);
    assert.deepEqual(calls, ['login', 'refresh']);
    assert.equal(requests, 2);

    let attempts = 0;
    globalThis.fetch = async () => { ++attempts; throw new TypeError('network disconnected'); };
    await assert.rejects(ApiService.request('/Payment', { method: 'POST' }), /network disconnected/);
    assert.equal(attempts, 1);
});
