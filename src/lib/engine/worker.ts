import { engineDb } from '@/lib/db';
import type { JobRow } from '@/lib/db/types';
import type { EngineDeps } from './deps';
import { processJob, type JobOutcome } from './process';

export interface WorkerSummary {
  workerId: string;
  claimed: number;
  done: number;
  skipped: number;
  failed: number;
  dead: number;
  stoppedBy: 'empty' | 'budget';
}

export interface WorkerOptions {
  workerId: string;
  /** Stop claiming after this many ms (default WORKER_STOP_CLAIMING_S). */
  stopClaimingMs?: number;
  /** Jobs processed at once inside this invocation (default WORKER_PARALLEL; the per-site cap is enforced in claim_jobs). */
  parallel?: number;
  batch?: number;
  /** Safety valve for tests. */
  maxBatches?: number;
}

/** Give back a claimed-but-unstarted job without burning an attempt (REL-07 checkpoint). */
async function release(deps: EngineDeps, job: JobRow, worker: string): Promise<void> {
  await deps.db.query(
    `update public.jobs set status = 'queued', locked_by = null, locked_until = null, attempts = greatest(attempts - 1, 0)
      where id = $1::bigint and locked_by = $2::text and status = 'running'`,
    [job.id, worker],
  );
}

/** Claim, process and complete jobs until the queue is empty or the time budget is spent. */
export async function runWorker(deps: EngineDeps, opts: WorkerOptions): Promise<WorkerSummary> {
  const started = deps.now().getTime();
  const stopAt = started + (opts.stopClaimingMs ?? deps.cfg.WORKER_STOP_CLAIMING_S * 1000);
  // Unstarted claimed jobs are handed back this long after claiming stops, 10 s before the function limit.
  const hardStop =
    stopAt +
    Math.max(0, deps.cfg.WORKER_MAX_DURATION_S - deps.cfg.WORKER_STOP_CLAIMING_S - 10) * 1000;
  const parallel = Math.max(1, opts.parallel ?? deps.cfg.WORKER_PARALLEL);
  const sum: WorkerSummary = {
    workerId: opts.workerId,
    claimed: 0,
    done: 0,
    skipped: 0,
    failed: 0,
    dead: 0,
    stoppedBy: 'empty',
  };

  for (let b = 0; b < (opts.maxBatches ?? Infinity); b++) {
    if (deps.now().getTime() >= stopAt) {
      sum.stoppedBy = 'budget';
      break;
    }
    const jobs = await engineDb.claimJobs(
      deps.db,
      opts.workerId,
      opts.batch ?? deps.cfg.WORKER_CLAIM_BATCH,
      deps.cfg.PER_SITE_CONCURRENCY,
    );
    if (jobs.length === 0) break;
    sum.claimed += jobs.length;
    const queue = [...jobs];
    const tally = (o: JobOutcome) => {
      if (o.status === 'done') sum.done++;
      else if (o.status === 'skipped') sum.skipped++;
      else {
        sum.failed++;
        if (o.final === 'dead') sum.dead++;
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(parallel, queue.length) }, async () => {
        for (;;) {
          const job = queue.shift();
          if (!job) return;
          if (deps.now().getTime() >= hardStop) {
            await release(deps, job, opts.workerId);
            continue;
          }
          tally(await processJob(deps, job, opts.workerId));
        }
      }),
    );
  }
  return sum;
}
