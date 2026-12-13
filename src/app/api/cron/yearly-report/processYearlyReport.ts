import { isVisible } from '@/lib/surprises';
import { customCategoryLabels } from '@/lib/customCategoryLabels';
import { db } from '@/lib/db';
import { startOfYear, endOfYear, subYears } from 'date-fns';
import * as Sentry from '@sentry/nextjs';
import { sendYearlyReportEmail } from '@/lib/yearlyReportEmail';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@/constants/constants';
import { TransactionType, Currency } from '@prisma/client';

interface User {
  clerkUserId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  settings: {
    defaultCurrency: Currency | null;
  } | null;
}

export async function processYearlyReportForUsers(users: User[]) {
  const today = new Date();
  const lastYear = subYears(today, 1);
  const lastYearStart = startOfYear(lastYear);
  const lastYearEnd = endOfYear(lastYear);

  const reportsSent = [];

  for (const user of users) {
    try {
      // Get user's transactions for last year
      const transactions = await db.transaction.findMany({
        where: {
          userId: user.clerkUserId,
          date: {
            gte: lastYearStart,
            lte: lastYearEnd,
          },
        },
        orderBy: {
          amountDefaultCurrency: 'desc',
        },
      });

      if (transactions.length === 0) {
        console.log(
          `No transactions for user ${user.email}, skipping yearly report`,
        );
        continue;
      }

      // Calculate statistics (excluding CCRepayment and CreditReceived)
      const expenses = transactions.filter(
        (t) => t.type === TransactionType.Expense && t.category !== 'CCRepayment',
      );
      const incomes = transactions.filter(
        (t) => t.type === TransactionType.Income && t.category !== 'CreditReceived',
      );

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

      // Group expenses by category
      const visibleExpenses = expenses.filter(isVisible);
      const visibleIncomes = incomes.filter(isVisible);
      const expensesByCategory = visibleExpenses.reduce(
        (acc, t) => {
          const category = t.category;
          if (!acc[category]) {
            acc[category] = { total: 0, count: 0 };
          }
          acc[category].total += t.amountDefaultCurrency;
          acc[category].count += 1;

          return acc;
        },
        {} as Record<string, { total: number; count: number }>,
      );

      // Group incomes by category
      const incomesByCategory = visibleIncomes.reduce(
        (acc, t) => {
          const category = t.category;
          if (!acc[category]) {
            acc[category] = { total: 0, count: 0 };
          }
          acc[category].total += t.amountDefaultCurrency;
          acc[category].count += 1;

          return acc;
        },
        {} as Record<string, { total: number; count: number }>,
      );

      // Convert to arrays and sort by total amount
      const expenseCategories = Object.entries(expensesByCategory)
        .map(([category, data]) => ({
          category,
          total: data.total,
          count: data.count,
          avgPerMonth: data.total / 12,
        }))
        .sort((a, b) => b.total - a.total);

      const incomeCategories = Object.entries(incomesByCategory)
        .map(([category, data]) => ({
          category,
          total: data.total,
          count: data.count,
          avgPerMonth: data.total / 12,
        }))
        .sort((a, b) => b.total - a.total);

      // Top 10 expenses by amount
      const topExpenses = visibleExpenses
        .slice(0, 10)
        .map((t) => ({
          text: t.text,
          amountDefaultCurrency: t.amountDefaultCurrency,
          currency: t.currency,
          date: t.date,
          category: t.category,
        }));

      // Top 10 incomes by amount
      const topIncomes = visibleIncomes.slice(0, 10).map((t) => ({
        text: t.text,
        amountDefaultCurrency: t.amountDefaultCurrency,
        currency: t.currency,
        date: t.date,
        category: t.category,
      }));

      const categoryLabels = await customCategoryLabels(
        user.clerkUserId,
        transactions.filter(isVisible),
      );

      // Send yearly report email
      await sendYearlyReportEmail({
        userEmail: user.email,
        userName: user.firstName || user.email,
        year: lastYear.getFullYear().toString(),
        totalTransactions: transactions.length,
        totalExpenses,
        totalIncomes,
        avgExpensesPerMonth,
        avgIncomesPerMonth,
        expenseCategories,
        incomeCategories,
        topExpenses,
        topIncomes,
        expenseCategoriesMap: { ...EXPENSE_CATEGORIES, ...categoryLabels },
        incomeCategoriesMap: { ...INCOME_CATEGORIES, ...categoryLabels },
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
