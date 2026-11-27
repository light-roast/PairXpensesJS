import test from 'node:test';
import assert from 'node:assert/strict';

test('browser login uses the original endpoint and plain JWT response', async () => {
    const storage = new Map();
    globalThis.window = {};
    globalThis.localStorage = {
        getItem: key => storage.get(key),
        setItem: (key, value) => storage.set(key, value)
    };
    globalThis.fetch = async (url, options) => {
        assert.ok(url.endsWith('/Account/Login'));
        assert.equal(options.method, 'POST');
        return new Response('web-jwt');
    };
    const { ApiService } = await import('../js/api.js');
    assert.equal(await ApiService.login('user', 'test-only'), true);
    assert.equal(storage.get('token'), 'web-jwt');
});
