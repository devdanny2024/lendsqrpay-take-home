import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.raw('ALTER TABLE loans ADD INDEX idx_funding (wallet_id, status, next_due_date), ALGORITHM=INPLACE, LOCK=NONE');
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('loans', (table) => table.dropIndex([], 'idx_funding'));
}
