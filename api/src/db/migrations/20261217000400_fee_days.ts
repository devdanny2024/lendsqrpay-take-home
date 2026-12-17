import type { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.createTable('loan_fee_days', (table) => {
    table.bigInteger('loan_id').unsigned().notNullable().references('loans.id');
    table.tinyint('instalment').unsigned().notNullable();
    table.date('business_day').notNullable();
    table.decimal('unpaid_principal', 18, 2).notNullable();
    table.decimal('cap', 18, 2).notNullable();
    table.decimal('fee', 18, 2).notNullable();
    table.string('rule', 40).notNullable();
    table.primary(['loan_id', 'instalment', 'business_day']);
  });
}

export async function down(knex: Knex) {
  await knex.schema.dropTable('loan_fee_days');
}
