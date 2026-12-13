import { afterEach, expect, test, vi } from 'vitest';
import {
  holidayOptions,
  isVisible,
  revealAt,
  validRevealDate,
  visibleTransactions,
} from '@/lib/surprises';
import { buildAnalysisInput, summarizeMonth } from '@/lib/monthlyReport/data';
import { transaction } from './fixtures';

afterEach(() => {
  vi.useRealTimers();
});

test('holiday choices disappear on the holiday', () => {
  const christmas = new Date(2026, 11, 25);
  const newYear = new Date(2027, 0, 1);

  const choices = holidayOptions(new Date(2026, 11, 13));

  expect(choices.map(({ date }) => date)).toEqual([christmas, newYear]);
  expect(choices.map(({ date }) => revealAt(date))).toEqual([
    new Date(2026, 11, 25, 10),
    new Date(2027, 0, 1, 10),
  ]);
  expect(holidayOptions(christmas)).toEqual([choices[1]]);
  expect(holidayOptions(newYear)).toEqual([]);
  expect(validRevealDate(null, christmas)).toBe(false);
  expect(validRevealDate(new Date(2026, 11, 25, 16), christmas)).toBe(false);
  expect(validRevealDate(newYear, christmas)).toBe(true);
});

test('details return exactly at 10 AM without changing the purchase date', () => {
  const hiddenUntil = revealAt(new Date(2026, 11, 25, 15, 42));
  const gift = transaction({
    hiddenUntil,
    text: 'Secret',
    category: 'donations',
  });

  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 25, 9, 59, 59, 999));

  const report = summarizeMonth([gift]);
  const analysis = buildAnalysisInput([gift], [gift], 'EUR', '2026-08');

  expect(report.totalExpenses).toBe(10);
  expect(report.totalDonations).toBe(0);
  expect(report.topExpenses).toEqual([]);
  expect(analysis.transactions).toEqual([]);
  expect(analysis.summary.categories).toEqual([]);
  expect(analysis.summary.previousTotalExpenses).toBe(10);
  expect(isVisible(gift)).toBe(false);

  vi.setSystemTime(new Date(2026, 11, 25, 10));

  expect(visibleTransactions()).toEqual({
    OR: [{ hiddenUntil: null }, { hiddenUntil: { lte: hiddenUntil } }],
  });
  expect(summarizeMonth([gift]).topExpenses).toEqual([gift]);
  expect(
    buildAnalysisInput([gift], [], 'EUR', '2026-08').transactions[0].date,
  ).toBe('2026-08-12');
});
