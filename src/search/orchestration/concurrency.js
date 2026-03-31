'use strict';

async function withConcurrency(tasks, limit, shouldStop, onEachSettled) {
  var results = new Array(tasks.length);
  var idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      if (shouldStop && shouldStop()) return;
      var i = idx++;
      if (i >= tasks.length) return;
      try {
        results[i] = await tasks[i]();
      } catch (e) {
        results[i] = [];
      }
      if (onEachSettled) {
        try {
          onEachSettled(i, results[i]);
        } catch (e2) { /* ignore merge/partial side effects */ }
      }
    }
  }
  var workers = [];
  for (var w = 0; w < Math.min(limit, tasks.length); w++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

module.exports = { withConcurrency };
