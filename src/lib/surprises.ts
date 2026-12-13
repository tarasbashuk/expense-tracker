import { setHours, startOfDay } from 'date-fns';

export function visibleTransactions(now = new Date()) {
  return { OR: [{ hiddenUntil: null }, { hiddenUntil: { lte: now } }] };
}

export function isVisible({ hiddenUntil }: { hiddenUntil: Date | null }) {
  return !hiddenUntil || hiddenUntil.getTime() <= Date.now();
}

export function revealAt(date: Date) {
  return setHours(startOfDay(date), 10);
}

export function validRevealDate(date: Date | null, now = new Date()) {
  return date instanceof Date && startOfDay(date) > now;
}

export function holidayOptions(today: Date) {
  const year = today.getFullYear();

  if (today.getMonth() < 10) return [];

  return [
    { id: 'surprise.christmas', date: new Date(year, 11, 25) },
    { id: 'surprise.newYear', date: new Date(year + 1, 0, 1) },
  ].filter(({ date }) => date > today);
}
