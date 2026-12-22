'use server';

import { currentUser } from '@clerk/nextjs/server';
import { decryptFloat } from '@/lib/crypto';
import { db } from '@/lib/db';
import { readMonthlyForecast } from '@/lib/monthlyForecast';

interface CategoryForecast {
  category: string;
  averageAmount: number;
}

interface MonthlyForecast {
  total?: number;
  categoryForecasts: CategoryForecast[];
  error?: string;
}

async function getMonthlyForecast(): Promise<MonthlyForecast> {
  const user = await currentUser();
  const userId = user?.id;
  const decryptKey = user?.primaryEmailAddressId;

  if (!userId) {
    return {
      categoryForecasts: [],
      error: 'User not found',
    };
  }

  // Get encryptData setting from user settings
  const settings = await db.settings.findUnique({
    where: { clerkUserId: userId },
    select: { encryptData: true },
  });

  const decode = (amount: number) =>
    settings?.encryptData && decryptKey
      ? decryptFloat(amount, decryptKey)
      : amount;

  try {
    return await readMonthlyForecast(userId, decode);
  } catch (error) {
    console.error('Error fetching monthly forecast:', error);

    return {
      categoryForecasts: [],
      error: 'Database error',
    };
  }
}

export default getMonthlyForecast;
