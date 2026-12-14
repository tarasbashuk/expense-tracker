// @vitest-environment jsdom

import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import { IntlProvider } from 'react-intl';
import { afterEach, expect, test } from 'vitest';
import LocalizedPickers from '@/components/shared/LocalizedPickers';

function calendar(locale: string) {
  return createElement(
    IntlProvider,
    { locale },
    createElement(
      LocalizedPickers,
      null,
      createElement(DateCalendar, { value: new Date(2026, 11, 13) }),
    ),
  );
}

afterEach(() => {
  cleanup();
});

test('calendar month and controls follow the selected language', () => {
  const { rerender } = render(calendar('uk-UA'));

  expect(screen.getByRole('button', { name: 'Наступний місяць' })).toBeTruthy();
  expect(screen.getByText(/грудень 2026/i)).toBeTruthy();

  rerender(calendar('en-US'));

  expect(screen.getByRole('button', { name: 'Next month' })).toBeTruthy();
  expect(screen.getByText(/December 2026/)).toBeTruthy();
});
