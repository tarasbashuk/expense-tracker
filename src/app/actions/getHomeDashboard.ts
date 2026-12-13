'use server';

import { visibleTransactions } from '@/lib/surprises';
import { currentUser } from '@clerk/nextjs/server';
import { TransactionType } from '@prisma/client';
import { Transaction } from '@/lib/tags';
import Decimal from 'decimal.js';
import * as Sentry from '@sentry/nextjs';

import { getMonthlyPaymentDay, hasRemainingPayments } from '@/lib/recurrence';
import { db } from '@/lib/db';
import { decrypt, decryptFloat } from '@/lib/crypto';
import {
  getExclusiveEndDate,
  getMonthToDateRanges,
  getUtcDate,
} from '@/lib/dateRange';
import { ExpenseCategory, IncomeCategory } from '@/constants/types';

export type HomeMonthlySummary = {
  income: number;
  expense: number;
  net: number;
  plannedExpense: number;
  expenseChangePercent: number | null;
};

export type HomeDashboardData = {
  monthlySummary: HomeMonthlySummary;
  recentTransactions: Transaction[];
};

const isLegacyCreditEntry = (transaction: Transaction) =>
  transaction.category === IncomeCategory.CreditReceived ||
  transaction.category === ExpenseCategory.CCRepayment;

const getTotals = (transactions: Transaction[]) => {
  let income = new Decimal(0);
  let expense = new Decimal(0);

  for (const transaction of transactions) {
    if (isLegacyCreditEntry(transaction)) continue;
    const amount = new Decimal(transaction.amountDefaultCurrency);
    if (transaction.type === TransactionType.Income) {
      income = income.plus(amount);
    } else {
      expense = expense.plus(amount);
    }
  }

  return { income, expense };
};

export default async function getHomeDashboard(): Promise<{
  data?: HomeDashboardData;
  error?: string;
}> {
  const user = await currentUser();
  const userId = user?.id;
  const decryptKey = user?.primaryEmailAddressId;
  if (!userId) return { error: 'User not found' };

  const { current, previous } = getMonthToDateRanges(new Date());

  try {
    const [settings, monthlyTransactions, recentTransactions] =
      await Promise.all([
        db.settings.findUnique({
          where: { clerkUserId: userId },
          select: { encryptData: true },
        }),
        db.transaction.findMany({
          where: {
            userId,
            date: {
              gte: getUtcDate(previous.start),
              lt: getExclusiveEndDate(current.end),
            },
          },
        }),
        db.transaction.findMany({
          where: {
            userId,
            ...visibleTransactions(),
            NOT: {
              OR: [
                { category: IncomeCategory.CreditReceived },
                { category: ExpenseCategory.CCRepayment },
              ],
            },
          },
          include: { tags: { where: { userId } } },
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          take: 5,
        }),
      ]);

    const shouldDecrypt = Boolean(settings?.encryptData && decryptKey);
    const decryptTransaction = (transaction: Transaction): Transaction =>
      shouldDecrypt && decryptKey
        ? {
            ...transaction,
            text: decrypt(transaction.text, decryptKey),
            amount: decryptFloat(transaction.amount, decryptKey),
            amountDefaultCurrency: decryptFloat(
              transaction.amountDefaultCurrency,
              decryptKey,
            ),
          }
        : transaction;

    const readableMonthlyTransactions =
      monthlyTransactions.map(decryptTransaction);
    const currentMonthStartUtc = getUtcDate(current.start);
    const previousPeriodEndUtc = getExclusiveEndDate(previous.end);
    const currentTransactions = readableMonthlyTransactions.filter(
      ({ date }) => date >= currentMonthStartUtc,
    );
    const previousTransactions = readableMonthlyTransactions.filter(
      ({ date }) => date < previousPeriodEndUtc,
    );
    const today = getUtcDate(current.end);
    const plannedExpense = readableMonthlyTransactions.reduce(
      (total, transaction) => {
        if (
          !transaction.isRecurring ||
          !hasRemainingPayments(transaction) ||
          transaction.type !== TransactionType.Expense ||
          isLegacyCreditEntry(transaction) ||
          transaction.date >= currentMonthStartUtc
        ) {
          return total;
        }

        const dueDate = new Date(
          Date.UTC(
            today.getUTCFullYear(),
            today.getUTCMonth(),
            getMonthlyPaymentDay(
              today.getUTCFullYear(),
              today.getUTCMonth(),
              transaction.date.getUTCDate(),
              transaction,
            ),
          ),
        );

        if (
          dueDate <= today ||
          (transaction.recurringEndDate &&
            dueDate > transaction.recurringEndDate)
        ) {
          return total;
        }

        return total.plus(transaction.amountDefaultCurrency);
      },
      new Decimal(0),
    );
    const currentTotals = getTotals(currentTransactions);
    const previousTotals = getTotals(previousTransactions);
    const expenseChangePercent = previousTotals.expense.isZero()
      ? null
      : currentTotals.expense
          .minus(previousTotals.expense)
          .div(previousTotals.expense)
          .mul(100)
          .toDecimalPlaces(0)
          .toNumber();

    return {
      data: {
        monthlySummary: {
          income: currentTotals.income.toNumber(),
          expense: currentTotals.expense.toNumber(),
          net: currentTotals.income.minus(currentTotals.expense).toNumber(),
          expenseChangePercent,
          plannedExpense: plannedExpense.toNumber(),
        },
        recentTransactions: recentTransactions.map(decryptTransaction),
      },
    };
  } catch (error) {
    Sentry.captureException(error);

    return { error: 'Unable to load dashboard' };
  }
}
