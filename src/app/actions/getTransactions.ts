'use server';

import readTransactions from '@/lib/readTransactions';

export default async function getTransactions(
  startDate: string,
  endDate: string,
  excludeCreditIncome = false,
) {
  return readTransactions(startDate, endDate, excludeCreditIncome);
}
