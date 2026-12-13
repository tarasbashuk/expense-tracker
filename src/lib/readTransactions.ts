import { visibleTransactions } from '@/lib/surprises';
import { db } from '@/lib/db';
import { currentUser } from '@clerk/nextjs/server';
import { Transaction } from '@/lib/tags';
import { decrypt, decryptFloat } from '@/lib/crypto';
import { IncomeCategory, ExpenseCategory } from '@/constants/types';
import * as Sentry from '@sentry/nextjs';
import { getExclusiveEndDate, getUtcDate } from '@/lib/dateRange';

async function readTransactions(
  startDate: string,
  endDate: string,
  excludeCreditIncome = false,
  scope: 'visible' | 'totals' = 'visible',
): Promise<{
  transactions?: Transaction[];
  error?: string;
}> {
  const user = await currentUser();
  const userId = user?.id;
  const decryptKey = user?.primaryEmailAddressId;

  if (!userId) {
    return { error: 'User not found' };
  }

  // Get encryptData setting from user settings
  const settings = await db.settings.findUnique({
    where: { clerkUserId: userId },
    select: { encryptData: true },
  });

  const shouldDecrypt = Boolean(settings?.encryptData && decryptKey);

  const formattedStart = getUtcDate(startDate);
  const exclusiveEnd = getExclusiveEndDate(endDate);

  try {
    const transactions = await db.transaction.findMany({
      include: { tags: { where: { userId } } },
      where: {
        userId,
        ...(scope === 'visible' ? visibleTransactions() : {}),
        date: {
          gte: formattedStart,
          lt: exclusiveEnd,
        },
        AND: [
          excludeCreditIncome
            ? {
                NOT: {
                  OR: [
                    { category: IncomeCategory.CreditReceived },
                    { category: ExpenseCategory.CCRepayment },
                  ],
                },
              }
            : {},
        ],
      },
      orderBy: [
        {
          date: 'desc',
        },
        {
          createdAt: 'desc',
        },
      ],
    });

    if (shouldDecrypt && decryptKey) {
      const decryptTransactions = transactions.map((transaction) => {
        return {
          ...transaction,
          text: decrypt(transaction.text, decryptKey),
          amount: decryptFloat(transaction.amount, decryptKey),
          amountDefaultCurrency: decryptFloat(
            transaction.amountDefaultCurrency,
            decryptKey,
          ),
        };
      });

      return { transactions: decryptTransactions };
    }

    return { transactions };
  } catch (error) {
    console.error('Error getting transactions:', error);
    Sentry.captureException(error);

    return { error: 'Database error' };
  }
}

export default readTransactions;
