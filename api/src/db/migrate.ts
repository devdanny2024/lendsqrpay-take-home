import path from 'node:path';
import { db } from './knex';
import { createMigrationSource } from './migration-source';
import { logger } from '../lib/logger';

const migrationConfig = {
  migrationSource: createMigrationSource(path.join(__dirname, 'migrations')),
  tableName: 'knex_migrations',
};

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'latest';

  if (command === 'contract') {
    await db.migrate.latest({
      migrationSource: createMigrationSource(path.join(__dirname, 'migrations'), undefined, true),
      tableName: 'knex_contract_migrations',
    });
  } else if (command === 'latest') {
    const [batch, applied] = await db.migrate.latest(migrationConfig);
    logger.info({ batch, applied }, 'migrations applied');
  } else if (command === 'rollback') {
    const [batch, rolledBack] = await db.migrate.rollback(migrationConfig);
    logger.info({ batch, rolledBack }, 'migrations rolled back');
  } else if (command === 'status') {
    const [completed, pending] = await db.migrate.list(migrationConfig);
    logger.info({ completed: completed.length, pending: pending.length }, 'migration status');
  } else {
    throw new Error(`Unknown migrate command: ${command}`);
  }
}

if (require.main === module) {
  main()
    .catch((error) => {
      logger.error({ err: error }, 'migration failed');
      process.exitCode = 1;
    })
    .finally(() => db.destroy());
}

export { migrationConfig };
