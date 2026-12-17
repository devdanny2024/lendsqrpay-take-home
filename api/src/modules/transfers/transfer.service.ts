import { db } from '../../db/knex';
import { BusinessRuleError, NotFoundError } from '../../lib/errors';
import { generateReference } from '../../lib/ids';
import { roundMoney } from '../../lib/money';
import type { AuthenticatedUser } from '../auth/auth.types';
import { insertLedgerEntries } from '../wallets/ledger.repository';
import {
  creditWallet,
  findWalletByAccountNumber,
  setWalletBalance,
  type WalletRow,
} from '../wallets/wallet.repository';
import { calculateTransferFee } from './fees';
import type { CreateTransferInput } from './transfer.schemas';
import { clock } from '../../lib/clock';

export interface TransferReceipt {
  reference: string;
  amount: number;
  fee: number;
  totalDebited: number;
  recipient: { accountNumber: string };
  narration: string | null;
  balanceAfter: number;
  createdAt: string;
}

export async function createTransfer(user: AuthenticatedUser, input: CreateTransferInput): Promise<TransferReceipt> {
  const fee = calculateTransferFee(input.amount);
  const narration = input.narration || null;

  return db.transaction(async (trx) => {
    const account = await findWalletByAccountNumber(input.accountNumber, trx);
    if (!account) throw new NotFoundError('Recipient account');

    // Opposite transfers must acquire both rows in the same order.
    const wallets = await trx<WalletRow>('wallets')
      .whereIn('id', [user.walletId, account.id])
      .orderBy('id')
      .forUpdate();
    const sender = wallets.find((w) => w.id === user.walletId);
    const receiver = wallets.find((w) => w.id === account.id);
    if (!sender) {
      throw new NotFoundError('Wallet');
    }
    if (sender.status !== 'active') {
      throw new BusinessRuleError('WALLET_FROZEN', 'Your wallet is not active');
    }

    if (!receiver || receiver.status !== 'active') {
      throw new NotFoundError('Recipient account');
    }
    if (receiver.id === sender.id) {
      throw new BusinessRuleError('SELF_TRANSFER', 'You cannot transfer to your own wallet');
    }

    const totalDebit = roundMoney(input.amount + fee);
    if (sender.balance < totalDebit) {
      throw new BusinessRuleError('INSUFFICIENT_FUNDS', 'Your balance is too low for this transfer');
    }

    const reference = generateReference('TRF');
    const balanceAfter = roundMoney(sender.balance - totalDebit);

    await creditWallet(receiver.id, input.amount, trx);
    await setWalletBalance(sender.id, balanceAfter, trx);

    await insertLedgerEntries(
      [
        {
          wallet_id: sender.id,
          direction: 'debit',
          amount: roundMoney(input.amount),
          category: 'transfer_out',
          reference,
          counterparty_wallet_id: receiver.id,
          narration,
        },
        {
          wallet_id: sender.id,
          direction: 'debit',
          amount: roundMoney(fee),
          category: 'transfer_fee',
          reference,
          counterparty_wallet_id: null,
          narration: 'Transfer fee',
        },
        {
          wallet_id: receiver.id,
          direction: 'credit',
          amount: roundMoney(input.amount),
          category: 'transfer_in',
          reference,
          counterparty_wallet_id: sender.id,
          narration,
        },
      ],
      trx,
    );

    await trx('transfers').insert({
      reference,
      sender_wallet_id: sender.id,
      receiver_wallet_id: receiver.id,
      amount: input.amount,
      fee: roundMoney(fee),
      narration,
      status: 'completed',
    });

    return {
      reference,
      amount: input.amount,
      fee: roundMoney(fee),
      totalDebited: roundMoney(totalDebit),
      recipient: { accountNumber: receiver.account_number },
      narration,
      balanceAfter: roundMoney(balanceAfter),
      createdAt: clock.now().toISOString(),
    };
  });
}
