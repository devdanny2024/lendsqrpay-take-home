import type { Knex } from 'knex';

export async function up(knex: Knex) {
  // Old receipts may have duplicates. Give each request a stable row to lock.
  await knex.schema.createTable('transfer_locks', (table) => {
    table.bigInteger('user_id').unsigned().notNullable();
    table.string('idempotency_key', 100).collate('utf8mb4_bin').notNullable();
    table.primary(['user_id', 'idempotency_key']);
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('transfer_locks');
}
