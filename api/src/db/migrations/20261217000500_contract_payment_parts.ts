import type { Knex } from 'knex';

// Run only after the last legacy originator has drained and open schedules have migrated.
export async function up(knex: Knex) {
  await knex.raw(`ALTER TABLE loans ADD CONSTRAINT chk_payment_parts CHECK (
    status = 'closed' OR JSON_CONTAINS_PATH(schedule, 'all',
      '$[0].lateFee', '$[0].lateFeePaid', '$[0].principalPaid', '$[0].interestPaid')
  )`);
}

export async function down(knex: Knex) {
  await knex.raw('ALTER TABLE loans DROP CHECK chk_payment_parts');
}
