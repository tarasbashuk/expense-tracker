import { clerkClient } from '@clerk/nextjs/server';
import Decimal from 'decimal.js';
import { ExpenseCategory, IncomeCategory } from '@/constants/types';
import { decrypt, decryptFloat } from '@/lib/crypto';
import { db } from '@/lib/db';
import { readMonthlyForecast } from '@/lib/monthlyForecast';
import { hasRemainingPayments } from '@/lib/recurrence';
import { visibleTransactions } from '@/lib/surprises';

type Report =
  | 'get_balance'
  | 'get_transactions'
  | 'get_summary'
  | 'get_category_stats'
  | 'get_recurring_transactions'
  | 'get_monthly_forecast';

interface Filters {
  start?: string;
  end?: string;
  category?: string;
  type?: 'Income' | 'Expense';
  offset?: number;
  limit?: number;
}

function previousMonths(count: number) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  return {
    gte: new Date(Date.UTC(year, month - count, 1)),
    lt: new Date(Date.UTC(year, month, 1)),
  };
}

export async function readReport(
  userId: string,
  report: Report,
  filters: Filters,
) {
  const settings = await db.settings.findUniqueOrThrow({
    where: { clerkUserId: userId },
    select: { encryptData: true, defaultCurrency: true, initialAmount: true },
  });
  const currency = settings.defaultCurrency;
  let key: string | null = null;

  if (settings.encryptData) {
    const clerk = await clerkClient();
    const user = await clerk.users.getUser(userId);

    key = user.primaryEmailAddressId;

    if (!key) throw new Error('Missing account key');
  }

  const decode = (value: number) => (key ? decryptFloat(value, key) : value);

  if (report === 'get_monthly_forecast') {
    const forecast = await readMonthlyForecast(userId, decode);

    return {
      currency,
      monthlyAverage: forecast.total.toFixed(2),
      categories: forecast.categoryForecasts.map(
        ({ category, averageAmount }) => ({
          label: 'Expense/' + category,
          amount: averageAmount.toFixed(2),
        }),
      ),
    };
  }

  const recurring = report === 'get_recurring_transactions';
  const list = report === 'get_transactions';
  const appTotals =
    report === 'get_balance' || (report === 'get_summary' && !filters.category);
  const grouped = report === 'get_category_stats';
  const limit = filters.limit ?? 50;
  const offset = filters.offset ?? 0;
  const excluded = [IncomeCategory.CreditReceived, ExpenseCategory.CCRepayment];

  const date = recurring
    ? previousMonths(1)
    : filters.start && filters.end
      ? { gte: new Date(filters.start), lte: new Date(filters.end) }
      : undefined;

  const rows = await db.transaction.findMany({
    where: {
      userId,
      date,
      type: recurring ? 'Expense' : filters.type,
      category: { equals: filters.category, notIn: excluded },
      ...(!appTotals && { AND: [visibleTransactions()] }),
      ...(recurring && {
        isRecurring: true,
        OR: [
          { recurringEndDate: null },
          {
            recurringEndDate: {
              gte: new Date(new Date().toISOString().slice(0, 10)),
            },
          },
        ],
      }),
    },
    select: {
      amountDefaultCurrency: true,
      category: !appTotals,
      type: true,
      hiddenUntil: list,
      text: list || recurring,
      amount: list || recurring,
      currency: list || recurring,
      date: list || recurring,
      recurringPaymentCount: recurring,
      recurringPaymentNumber: recurring,
      recurringEndDate: recurring,
      dayOfMonth: recurring,
      isLastDayOfMonth: recurring,
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    ...(list && { skip: offset, take: limit + 1 }),
  });

  if (list || recurring) {
    const page = list
      ? rows.slice(0, limit)
      : rows.filter(hasRemainingPayments);

    return {
      currency,
      nextOffset: list && rows.length > limit ? offset + limit : null,
      transactions: page.map((row) => ({
        date: row.date.toISOString().slice(0, 10),
        ...(list && row.hiddenUntil && { revealedSurprise: true }),
        text: key ? decrypt(row.text, key) : row.text,
        type: row.type,
        category: row.category,
        amount: decode(row.amount).toFixed(2),
        currency: row.currency,
        amountDefaultCurrency: decode(row.amountDefaultCurrency).toFixed(2),
        ...(recurring && {
          dayOfMonth: row.dayOfMonth,
          lastDay: row.isLastDayOfMonth,
          end: row.recurringEndDate,
        }),
      })),
    };
  }

  let income = new Decimal(0);
  let expenses = new Decimal(0);
  const groups = new Map<string, Decimal>();

  for (const row of rows) {
    const amount = new Decimal(decode(row.amountDefaultCurrency));

    if (grouped) {
      const label = row.type + '/' + row.category;

      groups.set(label, amount.plus(groups.get(label) ?? 0));
    }

    if (row.type === 'Income') {
      income = income.plus(amount);
    } else {
      expenses = expenses.plus(amount);
    }
  }

  const net = income.minus(expenses);

  if (report === 'get_balance') {
    const initial =
      settings.initialAmount == null ? 0 : decode(settings.initialAmount);

    return {
      currency,
      initialAmount: new Decimal(initial).toFixed(2),
      balance: net.plus(initial).toFixed(2),
    };
  }

  if (report === 'get_summary') {
    return {
      currency,
      scope: appTotals ? 'all' : 'visible',
      income: income.toFixed(2),
      expenses: expenses.toFixed(2),
      net: net.toFixed(2),
    };
  }

  const categories = Array.from(groups, ([label, total]) => ({
    label,
    amount: total.toFixed(2),
  }));

  return {
    currency,
    categories,
  };
}
