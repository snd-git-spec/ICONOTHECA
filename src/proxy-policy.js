'use strict';

/** Default max response body buffered in /proxy (bytes). */
const DEFAULT_PROXY_MAX_BYTES = 12 * 1024 * 1024;

/**
 * Parse ICONOTHECA_PROXY_ALLOWLIST: comma-separated hostnames or suffixes.
 * Empty / unset → no hostname restriction (loopback still blocked elsewhere).
 */
function parseProxyAllowlistFromEnv() {
  const raw = process.env.ICONOTHECA_PROXY_ALLOWLIST;
  if (raw == null || String(raw).trim() === '') return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function maxProxyBytesFromEnv() {
  const raw = process.env.ICONOTHECA_PROXY_MAX_BYTES;
  if (raw == null || raw === '') return DEFAULT_PROXY_MAX_BYTES;
  const n = parseInt(String(raw), 10);
  if (!Number.isFinite(n) || n < 256 * 1024) return DEFAULT_PROXY_MAX_BYTES;
  return Math.min(n, 64 * 1024 * 1024);
}

/**
 * @param {string} hostname lowercased
 * @param {string[]} allowlist from parseProxyAllowlistFromEnv()
 */
function isHostnameAllowedByProxyAllowlist(hostname, allowlist) {
  if (!hostname || !allowlist.length) return true;
  const h = String(hostname).toLowerCase();
  for (let i = 0; i < allowlist.length; i++) {
    const e = allowlist[i];
    if (!e) continue;
    if (h === e) return true;
    if (h.length > e.length && h.charAt(h.length - e.length - 1) === '.' && h.endsWith(e)) return true;
  }
  return false;
}

module.exports = {
  parseProxyAllowlistFromEnv,
  maxProxyBytesFromEnv,
  isHostnameAllowedByProxyAllowlist,
  DEFAULT_PROXY_MAX_BYTES,
};
