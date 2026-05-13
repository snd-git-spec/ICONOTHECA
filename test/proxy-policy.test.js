'use strict';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');

describe('proxy-policy', () => {
  let savedAllow;
  let savedMax;

  beforeEach(() => {
    savedAllow = process.env.ICONOTHECA_PROXY_ALLOWLIST;
    savedMax = process.env.ICONOTHECA_PROXY_MAX_BYTES;
    delete process.env.ICONOTHECA_PROXY_ALLOWLIST;
    delete process.env.ICONOTHECA_PROXY_MAX_BYTES;
  });

  afterEach(() => {
    if (savedAllow === undefined) delete process.env.ICONOTHECA_PROXY_ALLOWLIST;
    else process.env.ICONOTHECA_PROXY_ALLOWLIST = savedAllow;
    if (savedMax === undefined) delete process.env.ICONOTHECA_PROXY_MAX_BYTES;
    else process.env.ICONOTHECA_PROXY_MAX_BYTES = savedMax;
  });

  it('allowlist empty allows any host', () => {
    const {
      parseProxyAllowlistFromEnv,
      isHostnameAllowedByProxyAllowlist,
    } = require('../src/proxy-policy');
    assert.deepStrictEqual(parseProxyAllowlistFromEnv(), []);
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('evil.example', []), true);
  });

  it('allowlist matches exact and subdomain suffix', () => {
    process.env.ICONOTHECA_PROXY_ALLOWLIST = 'artic.edu, wikimedia.org';
    delete require.cache[require.resolve('../src/proxy-policy')];
    const {
      parseProxyAllowlistFromEnv,
      isHostnameAllowedByProxyAllowlist,
    } = require('../src/proxy-policy');
    const list = parseProxyAllowlistFromEnv();
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('artic.edu', list), true);
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('www.artic.edu', list), true);
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('upload.wikimedia.org', list), true);
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('wikimedia.org.evil.com', list), false);
    assert.strictEqual(isHostnameAllowedByProxyAllowlist('not-wikimedia.org', list), false);
  });

  it('max bytes default and clamp', () => {
    delete require.cache[require.resolve('../src/proxy-policy')];
    const { maxProxyBytesFromEnv, DEFAULT_PROXY_MAX_BYTES } = require('../src/proxy-policy');
    assert.strictEqual(maxProxyBytesFromEnv(), DEFAULT_PROXY_MAX_BYTES);
    process.env.ICONOTHECA_PROXY_MAX_BYTES = '999';
    delete require.cache[require.resolve('../src/proxy-policy')];
    assert.strictEqual(require('../src/proxy-policy').maxProxyBytesFromEnv(), DEFAULT_PROXY_MAX_BYTES);
    process.env.ICONOTHECA_PROXY_MAX_BYTES = String(2 * 1024 * 1024);
    delete require.cache[require.resolve('../src/proxy-policy')];
    assert.strictEqual(require('../src/proxy-policy').maxProxyBytesFromEnv(), 2 * 1024 * 1024);
  });
});
