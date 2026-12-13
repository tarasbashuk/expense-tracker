'use server';
import { transactionAccess } from '@/lib/surpriseAccess';
import { db } from '@/lib/db';
import { auth } from '@clerk/nextjs/server';

async function deleteTransaction(
  transactionId: string,
  accessToken?: string,
): Promise<{
  message?: string;
  error?: string;
}> {
  const { userId } = await auth();

  if (!userId) {
    return { error: 'User not found' };
  }

  try {
    const access = await transactionAccess(userId, accessToken);

    await db.$transaction(async (transactionDb) => {
      await transactionDb.transaction.deleteMany({
        where: {
          CCExpenseTransactionId: transactionId,
          ...access,
          userId,
        },
      });

      await transactionDb.transaction.delete({
        where: {
          id: transactionId,
          AND: [{ CCExpenseTransactionId: null }],
          ...access,
          userId,
        },
      });
    });

    return { message: 'Transaction deleted' };
  } catch (error) {
    console.error(error);

    return { error: 'Database error' };
  }
}

export default deleteTransaction;
