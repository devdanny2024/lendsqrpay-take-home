import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.raw(`ALTER TABLE ledger_entries
    ADD INDEX idx_wallet_history (wallet_id, created_at, id), ALGORITHM=INPLACE, LOCK=NONE`);
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('ledger_entries', (table) => table.dropIndex([], 'idx_wallet_history'));
}
