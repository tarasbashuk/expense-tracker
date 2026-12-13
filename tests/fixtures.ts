import type { Transaction } from '@/lib/tags';

export const transaction = (
  overrides: Partial<Transaction> = {},
): Transaction => ({
  id: 'test-transaction',
  userId: 'test-user',
  text: 'Groceries',
  amount: 10,
  amountDefaultCurrency: 10,
  currency: 'EUR',
  type: 'Expense',
  category: 'groceries',
  date: new Date('2026-08-12T00:00:00Z'),
  createdAt: new Date('2026-08-12T00:00:00Z'),
  updatedAt: new Date('2026-08-12T00:00:00Z'),
  isCreditTransaction: false,
  hiddenUntil: null,
  isRecurring: false,
  recurringEndDate: null,
  isLastDayOfMonth: false,
  dayOfMonth: null,
  recurringSeriesId: null,
  recurrenceEndMode: null,
  recurringPaymentCount: null,
  recurringPaymentNumber: null,
  CCExpenseTransactionId: null,
  ...overrides,
});
