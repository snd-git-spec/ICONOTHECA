'use strict';

/**
 * One JSON object per line (stdout / stderr). For operators and log aggregation — not exposed in the HTML UI.
 * Set ICONOTHECA_LOG_PLAIN=1 for human-readable fallback on stderr only.
 */
function line(level, msg, extra) {
  const plain = process.env.ICONOTHECA_LOG_PLAIN === '1';
  const row = Object.assign(
    { ts: new Date().toISOString(), level, msg: String(msg || '') },
    extra && typeof extra === 'object' ? extra : {}
  );
  if (plain) {
    const s = `[${row.ts}] ${level.toUpperCase()} ${row.msg}` + (extra ? ' ' + JSON.stringify(extra) : '');
    if (level === 'error') console.error(s);
    else console.log(s);
    return;
  }
  const text = JSON.stringify(row);
  if (level === 'error') console.error(text);
  else console.log(text);
}

module.exports = {
  info(msg, extra) { line('info', msg, extra); },
  warn(msg, extra) { line('warn', msg, extra); },
  error(msg, extra) { line('error', msg, extra); },
};
