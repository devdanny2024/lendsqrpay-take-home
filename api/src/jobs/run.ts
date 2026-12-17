import { db } from '../db/knex';
import { logger } from '../lib/logger';
import { markOverdueLoans } from './mark-overdue-loans';

import { accrueLateFees } from './accrue-late-fees';

const jobs: Record<string, () => Promise<unknown>> = {
  'accrue-late-fees': accrueLateFees,
  'migrate-schedules': () => accrueLateFees(true),
  'mark-overdue': markOverdueLoans,
};

async function main(): Promise<void> {
  const name = process.argv[2];
  const job = name ? jobs[name] : undefined;
  if (!job) {
    throw new Error(`Unknown job "${name ?? ''}". Available: ${Object.keys(jobs).join(', ')}`);
  }
  const result = await job();
  logger.info({ job: name, result }, 'job finished');
}

main()
  .catch((error) => {
    logger.error({ err: error }, 'job failed');
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
