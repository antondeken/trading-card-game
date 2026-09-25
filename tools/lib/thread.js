// Worker-thread entry point for pool.js. A job's `kind` picks what to run. Started with a job
// in workerData it runs that job and exits; started with { persistent: true } it waits for jobs
// sent as messages (used by the tuner, which runs thousands of small jobs).

import { parentPort, workerData } from 'node:worker_threads';
import { buildDb } from '../../public/js/engine/engine.js';
import { runSimulation } from '../../public/js/engine/sim.js';
import { runArenaShard } from './arena-core.js';

let lastPost = 0;
const tick = (payload) => {
  if (Date.now() - lastPost < 250) return;
  lastPost = Date.now();
  parentPort.postMessage({ type: 'progress', ...payload });
};

function handle(job, progress) {
  if (job.kind === 'sim') {
    const db = buildDb(job.cards);
    return { agg: runSimulation(db, job.cards, job.rules, job.cfg, (done) => progress && tick({ done }), { shard: job.shard, shards: job.shards }) };
  }
  if (job.kind === 'arena') return { score: runArenaShard(job, (s) => progress && tick({ score: s })) };
  throw new Error('Unknown job kind: ' + job.kind);
}

if (workerData && workerData.persistent) {
  parentPort.on('message', (job) => {
    try {
      parentPort.postMessage({ type: 'done', id: job.id, ...handle(job, false) });
    } catch (err) {
      parentPort.postMessage({ type: 'error', id: job.id, message: String((err && err.stack) || err) });
    }
  });
} else {
  parentPort.postMessage({ type: 'done', ...handle(workerData, true) });
}
