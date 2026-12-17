export interface SessionUser {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  walletId: number;
  accountNumber: string;
}

export interface Wallet {
  id: number;
  accountNumber: string;
  accountName: string | null;
  balance: number;
  currency: string;
  status: 'active' | 'frozen';
}

export interface Transaction {
  id: number;
  direction: 'credit' | 'debit';
  amount: number;
  category: string;
  reference: string;
  narration: string | null;
  counterparty: { name: string; accountNumber: string } | null;
  createdAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export type LoanStatus = 'active' | 'overdue' | 'closed';

export interface LoanSummary {
  id: number;
  reference: string;
  principal: number;
  totalRepayable: number;
  amountPaid: number;
  outstanding: number;
  tenureMonths: number;
  status: LoanStatus;
  nextDueDate: string | null;
  disbursedAt: string;
}

export interface Instalment {
  number: number;
  dueDate: string;
  principal: number;
  interest: number;
  amount: number;
  amountPaid: number;
  lateFee?: number;
  lateFeePaid?: number;
  status: 'pending' | 'partially_paid' | 'paid';
  paidAt: string | null;
  overdue: boolean;
}

export interface Plan {
  enabled: boolean;
  nextAttempt: { at: string; amount: number } | null;
}

export interface Attempt {
  id: number;
  loanId?: number;
  scheduledAt: string;
  amountCollected: number;
  amountAttempted: number;
  reason: string;
  result: 'collected' | 'partial' | 'nothing_collected' | 'failed';
}

export interface LoanDetail extends LoanSummary {
  autoRepay?: Plan;
  interestRate: number;
  interest: number;
  closedAt: string | null;
  schedule: Instalment[];
}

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

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}
