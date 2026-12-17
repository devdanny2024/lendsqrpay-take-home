import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('auto_repay', table => {
    table.bigInteger('loan_id').unsigned().primary().references('loans.id');
    table.bigInteger('wallet_id').unsigned().notNullable();
    table.boolean('enabled').notNullable();
    table.dateTime('next_at', { precision: 3 }).nullable();
    table.index(['next_at', 'loan_id'], 'idx_auto_due');
  });
  await knex.schema.createTable('auto_attempts', table => {
    table.bigIncrements('id');
    table.bigInteger('loan_id').unsigned().notNullable().references('loans.id');
    table.bigInteger('user_id').unsigned().notNullable();
    table.dateTime('scheduled_at', { precision: 3 }).notNullable();
    table.dateTime('attempted_at', { precision: 3 }).notNullable();
    table.decimal('amount_attempted', 18, 2).notNullable();
    table.decimal('amount_collected', 18, 2).notNullable();
    table.string('reference', 50).nullable();
    table.enum('result', ['collected', 'partial', 'nothing_collected', 'failed']).notNullable();
    table.string('reason', 160).notNullable();
    table.unique(['loan_id', 'scheduled_at']);
    table.index(['user_id', 'id']);
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('auto_attempts');
  await knex.schema.dropTable('auto_repay');
}
