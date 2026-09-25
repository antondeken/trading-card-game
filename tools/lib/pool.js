// Runs simulator/arena work on several CPU cores (Node worker threads). Each job plays one
// shard of the games; see thread.js.

import { Worker } from 'node:worker_threads';
import os from 'node:os';

export const defaultThreads = () => Math.max(1, Math.min(os.cpus().length - 1, 16));

/**
 * Start one worker per job. onProgress(jobIndex, message) gets the progress messages.
 * Resolves with each job's final message, in job order.
 */
export function runThreads(jobs, onProgress) {
  const url = new URL('./thread.js', import.meta.url);
  return Promise.all(
    jobs.map(
      (job, k) =>
        new Promise((resolve, reject) => {
          const w = new Worker(url, { workerData: job });
          w.on('message', (m) => (m.type === 'done' ? resolve(m) : onProgress && onProgress(k, m)));
          w.on('error', reject);
          w.on('exit', (code) => code !== 0 && reject(new Error('Worker thread exited with code ' + code)));
        })
    )
  );
}

/**
 * A set of long-lived worker threads for running many small jobs. pool.run(job) resolves with
 * the job's result; pool.close() stops the threads.
 */
export function createPool(threads = defaultThreads()) {
  const url = new URL('./thread.js', import.meta.url);
  const idle = [];
  const queue = [];
  const pending = new Map();
  let nextId = 1;
  const pump = () => {
    while (idle.length && queue.length) {
      const w = idle.pop();
      const { job, resolve, reject } = queue.shift();
      const id = nextId++;
      pending.set(id, { resolve, reject, w });
      w.postMessage({ ...job, id });
    }
  };
  const workers = Array.from({ length: threads }, () => {
    const w = new Worker(url, { workerData: { persistent: true } });
    w.on('message', (m) => {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      idle.push(w);
      if (m.type === 'error') p.reject(new Error(m.message));
      else p.resolve(m);
      pump();
    });
    w.on('error', (err) => {
      for (const p of pending.values()) p.reject(err);
    });
    idle.push(w);
    return w;
  });
  return {
    threads,
    run: (job) => new Promise((resolve, reject) => {
      queue.push({ job, resolve, reject });
      pump();
    }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}

/** Split `base` into `threads` jobs that differ only in their shard number. */
export const shardJobs = (base, threads) => Array.from({ length: threads }, (_, shard) => ({ ...base, shard, shards: threads }));
