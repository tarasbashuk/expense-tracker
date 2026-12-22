import { ExpenseCategory } from '@/constants/types';
import { db } from './db';
import { isVisible } from './surprises';

const MONTHS_IN_YEAR = 12;

function monthlyAverage(total: number) {
  return Math.round((total / MONTHS_IN_YEAR) * 100) / 100;
}

export async function readMonthlyForecast(
  userId: string,
  decode: (amount: number) => number,
) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const rows = await db.transaction.findMany({
    where: {
      userId,
      type: 'Expense',
      date: {
        gte: new Date(Date.UTC(year - 1, month, 1)),
        lt: new Date(Date.UTC(year, month, 1)),
      },
      category: {
        notIn: [ExpenseCategory.Others, ExpenseCategory.CCRepayment],
      },
    },
    select: { category: true, amountDefaultCurrency: true, hiddenUntil: true },
  });

  const groups = new Map<string, number>();
  let total = 0;

  for (const row of rows) {
    const amount = decode(row.amountDefaultCurrency);

    total += amount;

    if (!isVisible(row)) continue;

    groups.set(row.category, (groups.get(row.category) ?? 0) + amount);
  }

  const categoryForecasts = Array.from(groups, ([category, amount]) => ({
    category,
    averageAmount: monthlyAverage(amount),
  }));

  categoryForecasts.sort((a, b) => b.averageAmount - a.averageAmount);

  return { total: monthlyAverage(total), categoryForecasts };
}
