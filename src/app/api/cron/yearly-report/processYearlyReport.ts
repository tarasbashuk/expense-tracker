import { clerkClient } from '@clerk/nextjs/server';
import { getYearlyOverview } from '@/lib/yearlyOverview';
import {
  getReportTransactions,
  decodeReportTransactions,
} from '@/lib/monthlyReport/data';
import { ExpenseCategory } from '@/constants/types';
import { isVisible } from '@/lib/surprises';
import { customCategoryLabels } from '@/lib/customCategoryLabels';
import { db } from '@/lib/db';
import { startOfYear, endOfYear, subYears } from 'date-fns';
import * as Sentry from '@sentry/nextjs';
import { sendYearlyReportEmail } from '@/lib/yearlyReportEmail';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isCreditCardCategory,
} from '@/constants/constants';
import { TransactionType, Currency } from '@prisma/client';

interface User {
  clerkUserId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  settings: {
    defaultCurrency: Currency | null;
    language: string | null;
    encryptData: boolean | null;
    creditCardTrackingEnabled: boolean;
  } | null;
}

function summarizeCategories(
  rows: { category: string; amountDefaultCurrency: number }[],
) {
  const groups = new Map<string, { total: number; count: number }>();

  for (const row of rows) {
    const group = groups.get(row.category) ?? { total: 0, count: 0 };

    group.total += row.amountDefaultCurrency;
    group.count++;
    groups.set(row.category, group);
  }

  return Array.from(groups, ([category, group]) => ({
    category,
    ...group,
    avgPerMonth: group.total / 12,
  })).sort((a, b) => b.total - a.total);
}

function labeledCategories(
  rows: ReturnType<typeof summarizeCategories>,
  labels: Record<string, string>,
) {
  return rows.map(({ category, total, count }) => ({
    category: labels[category] ?? category,
    total,
    count,
  }));
}

function largestByCategory<
  T extends { category: string; amountDefaultCurrency: number },
>(rows: T[]) {
  const largest = new Map<string, T>();

  for (const row of rows) {
    const previous = largest.get(row.category);

    if (
      !previous ||
      row.amountDefaultCurrency > previous.amountDefaultCurrency
    ) {
      largest.set(row.category, row);
    }
  }

  return [...largest.values()]
    .sort((a, b) => b.amountDefaultCurrency - a.amountDefaultCurrency)
    .slice(0, 10);
}

export async function processYearlyReportForUsers(
  users: User[],
  deadline: number,
) {
  const today = new Date();
  const lastYear = subYears(today, 1);
  const lastYearStart = startOfYear(lastYear);
  const lastYearEnd = endOfYear(lastYear);

  const reportsSent = [];

  for (const user of users) {
    try {
      // Get user's transactions for last year
      const rows = await db.transaction.findMany({
        where: {
          userId: user.clerkUserId,
          date: {
            gte: lastYearStart,
            lte: lastYearEnd,
          },
        },
      });
      const transactions = getReportTransactions(
        rows,
        user.settings?.creditCardTrackingEnabled ?? false,
      );

      if (transactions.length === 0) {
        console.log(
          `No transactions for user ${user.email}, skipping yearly report`,
        );
        continue;
      }

      const encrypted = Boolean(user.settings?.encryptData);
      const account = encrypted
        ? await (await clerkClient()).users.getUser(user.clerkUserId)
        : null;
      const entries = decodeReportTransactions(
        transactions.filter((t) => !isCreditCardCategory(t.category)),
        encrypted,
        account?.primaryEmailAddressId,
      );
      const expenses = entries.filter(
        (t) => t.type === TransactionType.Expense,
      );
      const incomes = entries.filter((t) => t.type === TransactionType.Income);

      const totalExpenses = expenses.reduce(
        (sum, t) => sum + t.amountDefaultCurrency,
        0,
      );
      const totalIncomes = incomes.reduce(
        (sum, t) => sum + t.amountDefaultCurrency,
        0,
      );

      // Calculate average per month
      const avgExpensesPerMonth = totalExpenses / 12;
      const avgIncomesPerMonth = totalIncomes / 12;

      const visibleExpenses = expenses.filter(isVisible);
      const visibleIncomes = incomes.filter(isVisible);
      const expenseCategories = summarizeCategories(visibleExpenses);
      const incomeCategories = summarizeCategories(visibleIncomes);
      const donations = expenseCategories.find(
        (row) => row.category === ExpenseCategory.Donations,
      );
      const categoryLabels = await customCategoryLabels(
        user.clerkUserId,
        entries.filter(isVisible),
      );
      const expenseCategoriesMap = { ...EXPENSE_CATEGORIES, ...categoryLabels };
      const incomeCategoriesMap = { ...INCOME_CATEGORIES, ...categoryLabels };
      const year = String(lastYear.getFullYear());
      const overview =
        visibleExpenses.length || visibleIncomes.length
          ? await getYearlyOverview(
              {
                year,
                currency: user.settings?.defaultCurrency ?? Currency.EUR,
                totalExpenses,
                totalIncomes,
                expenses: labeledCategories(
                  expenseCategories,
                  expenseCategoriesMap,
                ),
                incomes: labeledCategories(
                  incomeCategories,
                  incomeCategoriesMap,
                ),
              },
              user.settings?.language ?? 'ENG',
              deadline,
            )
          : null;

      // Send yearly report email
      await sendYearlyReportEmail({
        userEmail: user.email,
        userName: user.firstName || user.email,
        year,
        overview,
        totalDonations: donations?.total ?? 0,
        donationCount: donations?.count ?? 0,
        totalTransactions: transactions.length,
        totalExpenses,
        totalIncomes,
        avgExpensesPerMonth,
        avgIncomesPerMonth,
        expenseCategories,
        incomeCategories,
        topExpenses: largestByCategory(visibleExpenses),
        topIncomes: largestByCategory(visibleIncomes),
        expenseCategoriesMap,
        incomeCategoriesMap,
        defaultCurrency: user.settings?.defaultCurrency ?? undefined,
      });

      reportsSent.push(user.email);
      console.log(`Yearly report sent to ${user.email}`);
    } catch (error) {
      console.error(
        `Failed to process yearly report for ${user.email}:`,
        error,
      );
      Sentry.captureException(error);
    }
  }

  return {
    reportsSent,
    year: lastYear.getFullYear().toString(),
  };
}
