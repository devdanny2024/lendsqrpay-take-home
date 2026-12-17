import { writeFile } from 'node:fs/promises';
import { config } from './config';
import { db } from './db/knex';
import { accrueLateFees } from './jobs/accrue-late-fees';
import { markOverdueLoans } from './jobs/mark-overdue-loans';
import { logger } from './lib/logger';
import { runAutoRepay } from './modules/auto-repay/worker';

const running = new Set<Promise<void>>();
const timers: NodeJS.Timeout[] = [];

function schedule(name: string, job: () => Promise<unknown>, interval: number) {
  let busy = false;
  function tick() {
    if (busy) return;
    busy = true;
    const run = job()
      .then(result => { if (result) logger.info({ name, result }, 'job finished'); })
      .catch(err => logger.error({ err, name }, 'job failed'))
      .finally(() => {
        busy = false;
        running.delete(run);
      });
    running.add(run);
  }
  tick();
  timers.push(setInterval(tick, interval));
}

async function main() {
  await db.raw('SELECT 1');
  if (process.env.WORKER_HEARTBEAT) {
    const file = process.env.WORKER_HEARTBEAT;
    schedule('heartbeat', async () => {
      await db.raw('SELECT 1');
      await writeFile(file, 'ready');
    }, 15000);
  }
  if (config.autoRepay) schedule('auto-repay', runAutoRepay, 5000);
  schedule('overdue', markOverdueLoans, config.jobs.overdueSweepIntervalMs);
  schedule('fees', accrueLateFees, config.jobs.overdueSweepIntervalMs);
  logger.info({ autoRepay: config.autoRepay }, 'worker started');

  const shutdown = async () => {
    timers.forEach(timer => clearInterval(timer));
    await Promise.allSettled(running);
    await db.destroy();
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
}

main().catch(err => {
  logger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
