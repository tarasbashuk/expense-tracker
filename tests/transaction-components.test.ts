// @vitest-environment jsdom

import { installUrlTest } from './url-test-helpers';
import { createElement, type ReactNode, type ComponentProps } from 'react';
import type DatePeriodFilter from '@/components/shared/DatePeriodFilter';
import {
  cleanup,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntlProvider } from 'react-intl';
import { TagCatalogProvider } from '@/components/tags/useTagCatalog';
import { messages } from '@/locales';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Transaction } from '@prisma/client';
import RecurringTransactionsList from '@/components/RecurringTransactionsList';
import TransactionItem from '@/components/TransactionItem';
import TransactionList from '@/components/TransactionList';
import TransactionRows from '@/components/TransactionRows';
import MobileTransactionItem from '@/components/history/MobileTransactionItem';
import PeriodBalance from '@/components/history/PeriodBalance';
import HistoryFiltersSheet from '@/components/history/HistoryFiltersSheet';
import RecentTransactions from '@/components/home/RecentTransactions';

const render = (element: ReactNode) =>
  rtlRender(element, { wrapper: TagCatalogProvider });

const mocks = vi.hoisted(() => ({
  saveTemplate: vi.fn(),
  setTransactions: vi.fn(),
  setTransactionDraft: vi.fn(),
  setTransactionId: vi.fn(),
  setIsCopyTransactionFlow: vi.fn(),
  setIsTransactionModalOpen: vi.fn(),
  requestTransactionsRefresh: vi.fn(),
  refresh: vi.fn(),
  getTransactions: vi.fn(),
  getIncomeExpense: vi.fn(),
  deleteTransaction: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

// Keep server-only Prisma and Clerk dependencies out of component tests.
vi.mock('@/app/actions/customCategories', () => ({
  getCustomCategories: vi.fn().mockResolvedValue({ categories: [] }),
  saveCustomCategory: vi.fn(),
  archiveCustomCategory: vi.fn(),
}));

vi.mock('@/app/actions/tags', () => ({
  getTags: vi.fn().mockResolvedValue({
    tags: [
      {
        id: 'trip',
        name: 'Trip',
        normalizedName: 'trip',
        color: 'blue',
        userId: 'owner',
      },
    ],
  }),
}));

vi.mock('@/context/SettingsContexts', () => ({
  useSettings: () => ({ settings: { defaultCurrency: 'EUR' } }),
}));

vi.mock('@/context/TranasctionsContext', () => ({
  useTransactions: () => ({
    ...mocks,
    transactions: [transaction],
    transactionsRefreshKey: 0,
  }),
}));

vi.mock('@/app/actions/quickTransactionTemplates', () => ({
  saveQuickTransactionTemplate: mocks.saveTemplate,
}));

vi.mock('@/app/actions/getRecurringTransactions', () => ({
  default: vi.fn(async () => ({ transactions: [] })),
}));

vi.mock('@/app/actions/getMonthlyForecast', () => ({
  default: vi.fn(async () => ({ categoryForecasts: [] })),
}));

vi.mock('@/app/actions/getTransactions', () => ({
  default: mocks.getTransactions,
}));

vi.mock('@/app/actions/getIncomeExpense', () => ({
  default: mocks.getIncomeExpense,
}));

vi.mock('@/components/shared/DatePeriodFilter', () => ({
  default: ({
    mode,
    range,
    onModeChange,
    onPrevious,
    onCustomRangeChange,
  }: ComponentProps<typeof DatePeriodFilter>) =>
    createElement(
      'div',
      null,
      createElement(
        'output',
        { 'data-testid': 'selected-period' },
        `${mode}:${range.start}:${range.end}`,
      ),
      createElement(
        'button',
        { onClick: () => onModeChange('quarter') },
        'Quarter period',
      ),
      createElement(
        'button',
        { onClick: () => onModeChange('year') },
        'Year period',
      ),
      createElement('button', { onClick: onPrevious }, 'Previous period'),
      createElement(
        'button',
        {
          onClick: () => {
            onModeChange('custom');
            onCustomRangeChange({ start: '2025-02-03', end: '2025-02-15' });
          },
        },
        'Custom period',
      ),
    ),
}));

vi.mock('@mui/x-date-pickers/LocalizationProvider', () => ({
  LocalizationProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/components/ImportStatementModal', () => ({
  default: () =>
    createElement('div', { role: 'dialog', 'aria-label': 'Import statement' }),
}));

vi.mock('@/components/TransactionsDataGrid', () => ({ default: () => null }));

vi.mock('next/navigation', async () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: (await import('./url-test-helpers')).useTestSearchParams,
}));

vi.mock('@/app/actions/deleteTransaction', () => ({
  default: mocks.deleteTransaction,
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: mocks.success, error: mocks.error },
}));

const transaction: Transaction = {
  id: 'transaction-1',
  userId: 'user-1',
  text: 'Coffee',
  amount: 20,
  amountDefaultCurrency: 5,
  currency: 'PLN',
  type: 'Expense',
  category: 'dining',
  date: new Date('2026-09-27T12:00:00Z'),
  createdAt: new Date('2026-09-27T12:00:00Z'),
  updatedAt: new Date('2026-09-27T12:00:00Z'),
  isRecurring: false,
  recurringEndDate: null,
  isLastDayOfMonth: false,
  dayOfMonth: null,
  recurringSeriesId: null,
  recurrenceEndMode: null,
  recurringPaymentCount: null,
  recurringPaymentNumber: null,
  isCreditTransaction: false,
  hiddenUntil: null,
  CCExpenseTransactionId: null,
};

const renderWithIntl = (element: ReturnType<typeof createElement>) =>
  render(
    createElement(
      IntlProvider,
      {
        locale: 'en-US',
        messages: messages['en-US'],
        onError: (error) => {
          throw error;
        },
      },
      element,
    ),
  );

const renderRecent = () =>
  renderWithIntl(
    createElement(RecentTransactions, { transactions: [transaction] }),
  );

beforeEach(() => {
  installUrlTest('/transactions');
  mocks.deleteTransaction.mockResolvedValue({ message: 'Transaction deleted' });
  mocks.getTransactions.mockResolvedValue({ transactions: [transaction] });
  mocks.getIncomeExpense.mockResolvedValue({ income: 0, expense: 5 });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('list item menu exposes transaction actions with accessible labels and the correct transaction ID', async () => {
  const user = userEvent.setup();
  const handleEdit = vi.fn();
  const handleCopy = vi.fn();
  const handleDelete = vi.fn();
  renderWithIntl(
    createElement(TransactionItem, {
      transaction,
      handleEdit,
      handleCopy,
      handleDelete,
    }),
  );

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(
    screen.getByRole('menuitem', { name: 'Repeat transaction' }),
  );
  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));

  expect(handleEdit).toHaveBeenCalledExactlyOnceWith(transaction.id);
  expect(handleCopy).toHaveBeenCalledExactlyOnceWith(transaction.id);
  expect(handleDelete).toHaveBeenCalledExactlyOnceWith(transaction.id);
  expect(screen.getByText('20 zł')).toBeTruthy();
});

test.each([
  ['Edit', false],
  ['Repeat transaction', true],
] as const)(
  'dashboard %s opens the selected transaction with the appropriate mode',
  async (name, copy) => {
    const user = userEvent.setup();
    renderRecent();

    await user.click(
      screen.getByRole('button', { name: 'Transaction actions' }),
    );
    await user.click(screen.getByRole('menuitem', { name }));

    expect(mocks.setTransactions).toHaveBeenCalledWith([transaction]);
    expect(mocks.setTransactionDraft).toHaveBeenCalledWith(null);
    expect(mocks.setTransactionId).toHaveBeenCalledWith(transaction.id);
    expect(mocks.setIsCopyTransactionFlow).toHaveBeenCalledWith(copy);
    expect(mocks.setIsTransactionModalOpen).toHaveBeenCalledWith(true);
  },
);

test('cancelling deletion keeps the transaction and does not contact the server', async () => {
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));

  expect(await screen.findByText('Delete transaction?')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(mocks.deleteTransaction).not.toHaveBeenCalled();
  expect(mocks.setTransactions).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

test('successful deletion removes only the selected transaction and refreshes dashboard data', async () => {
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await user.click(await screen.findByRole('button', { name: 'Delete' }));

  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());

  expect(mocks.deleteTransaction).toHaveBeenCalledExactlyOnceWith(
    transaction.id,
  );
  expect(mocks.success).toHaveBeenCalledWith('Transaction deleted');
  expect(mocks.requestTransactionsRefresh).toHaveBeenCalledOnce();
  const update = mocks.setTransactions.mock.calls[0][0];
  const other = { ...transaction, id: 'transaction-2' };

  expect(update([transaction, other])).toEqual([other]);
});

test('failed deletion shows an error without removing the transaction or reporting success', async () => {
  mocks.deleteTransaction.mockResolvedValue({ error: 'Database error' });
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await user.click(await screen.findByRole('button', { name: 'Delete' }));

  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith('Database error'),
  );

  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(mocks.setTransactions).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();
  expect(mocks.requestTransactionsRefresh).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

test('empty dashboard list shows an empty state without transaction actions', () => {
  renderWithIntl(createElement(RecentTransactions, { transactions: [] }));

  expect(screen.getByText('No transactions yet')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

const renderHistory = async () => {
  renderWithIntl(createElement(TransactionList));
  await waitFor(() => expect(mocks.setTransactions).toHaveBeenCalled());
  mocks.setTransactions.mockClear();
};

test.each(['Edit', 'Repeat transaction'])(
  'transaction history exposes %s through the list item',
  async (name) => {
    const user = userEvent.setup();
    await renderHistory();

    await user.click(
      screen.getByRole('button', { name: 'Transaction actions' }),
    );
    await user.click(screen.getByRole('menuitem', { name }));

    expect(mocks.setTransactionId).toHaveBeenCalledWith(transaction.id);
    expect(mocks.setIsTransactionModalOpen).toHaveBeenCalledWith(true);

    if (name === 'Repeat transaction') {
      expect(mocks.setIsCopyTransactionFlow).toHaveBeenCalledWith(true);
    }
  },
);

test('transaction history keeps the record when deletion fails', async () => {
  mocks.deleteTransaction.mockResolvedValue({ error: 'Database error' });
  const user = userEvent.setup();
  await renderHistory();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await user.click(await screen.findByRole('button', { name: 'Delete' }));

  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith('Database error'),
  );

  expect(mocks.setTransactions).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();
  expect(mocks.requestTransactionsRefresh).not.toHaveBeenCalled();
});

test('description search is applied through the URL and clearing restores results', async () => {
  const user = userEvent.setup();
  await renderHistory();

  await user.type(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
    'missing',
  );

  await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());
  expect(
    screen.getByText('No matching transactions in this period'),
  ).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('q')).toBe('missing');

  await user.click(screen.getByRole('button', { name: 'Clear search' }));

  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('q')).toBe(null);
});

test('saving a shortcut copies original currency and amount rather than the converted amount', async () => {
  mocks.saveTemplate.mockResolvedValue({ template: { id: 'new-template' } });
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Save as shortcut' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(mocks.saveTemplate).toHaveBeenCalledExactlyOnceWith({
    label: 'Coffee',
    text: 'Coffee',
    tagIds: [],
    amount: 20,
    currency: 'PLN',
    category: 'dining',
    type: 'Expense',
  });
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
});

test('shortcut can omit the amount and preserves the dialog on failure', async () => {
  mocks.saveTemplate.mockResolvedValue({ error: 'Template limit reached' });
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Save as shortcut' }));
  await user.click(
    screen.getByRole('checkbox', { name: 'Keep amount: 20 zł' }),
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(mocks.saveTemplate.mock.calls[0][0].amount).toBeUndefined();
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Template limit reached',
  );
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

test('desktop search and additional filters are directly available', async () => {
  const user = userEvent.setup();
  await renderHistory();
  const search = screen.getByRole('textbox', {
    name: 'Search by description or amount',
  });

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /^Filters/ })).toBeNull();
  expect(screen.queryByText('Entire selected period')).toBeNull();

  await user.type(search, 'Coffee');

  expect(
    screen.getByRole('button', { name: 'Reset search and filters' }),
  ).toBeTruthy();
});

test('transaction actions stay hidden until the menu opens and Escape dismisses it', async () => {
  const user = userEvent.setup();
  renderRecent();

  expect(screen.queryByRole('menuitem')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Edit transaction: Coffee' }),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));

  expect(screen.getAllByRole('menuitem')).toHaveLength(4);

  await user.keyboard('{Escape}');

  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(mocks.deleteTransaction).not.toHaveBeenCalled();
});

test.each([
  'Quarter period',
  'Year period',
  'Previous period',
  'Custom period',
])('desktop reset preserves %s', async (period) => {
  const user = userEvent.setup();
  await renderHistory();
  await user.click(screen.getByRole('button', { name: period }));
  await waitFor(() => expect(mocks.getTransactions).toHaveBeenCalledTimes(2));
  const selectedPeriod = screen.getByTestId('selected-period').textContent;
  const periodRequest = mocks.getTransactions.mock.calls.at(-1);

  expect(
    screen.queryByRole('button', { name: 'Reset search and filters' }),
  ).toBeNull();

  await user.type(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
    'Coffee',
  );

  expect(
    screen.getByRole('button', { name: 'Reset search and filters' }),
  ).toBeTruthy();

  await user.click(
    screen.getByRole('button', { name: 'Reset search and filters' }),
  );

  expect(screen.getByTestId('selected-period').textContent).toBe(
    selectedPeriod,
  );
  expect(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
  ).toHaveProperty('value', '');
  expect(
    screen.queryByRole('button', { name: 'Reset search and filters' }),
  ).toBeNull();
  expect(mocks.getTransactions).toHaveBeenCalledTimes(2);
  expect(mocks.getTransactions.mock.calls.at(-1)).toEqual(periodRequest);
});

test('desktop recurring filter applies through the URL and preserves the search draft', async () => {
  const user = userEvent.setup();
  await renderHistory();
  const search = screen.getByRole('textbox', {
    name: 'Search by description or amount',
  });

  await user.type(search, 'Coffee');
  await user.click(screen.getByRole('checkbox', { name: 'Recurring only' }));

  expect((search as HTMLInputElement).value).toBe('Coffee');
  expect(
    screen.getByText('No matching transactions in this period'),
  ).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('recurring')).toBe(
    '1',
  );

  await user.click(
    screen.getByRole('button', { name: 'Reset search and filters' }),
  );

  expect(
    (
      screen.getByRole('checkbox', {
        name: 'Recurring only',
      }) as HTMLInputElement
    ).checked,
  ).toBe(false);
  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('recurring')).toBe(
    null,
  );
});

test('date groups share a heading per day and preserve transaction order and amounts', () => {
  const transactions = [
    {
      ...transaction,
      id: 'first',
      text: 'First',
      date: new Date(2026, 9, 11, 18),
    },
    {
      ...transaction,
      id: 'second',
      text: 'Second',
      date: new Date(2026, 9, 11, 8),
    },
    {
      ...transaction,
      id: 'third',
      text: 'Third',
      date: new Date(2026, 9, 10, 12),
    },
  ];

  const { container, rerender } = renderWithIntl(
    createElement(TransactionRows, {
      transactions,
      handleEdit: vi.fn(),
      handleDelete: vi.fn(),
    }),
  );

  expect(
    Array.from(container.querySelectorAll('time')).map((time) => time.dateTime),
  ).toEqual(['2026-10-11', '2026-10-10']);
  expect(
    screen
      .getAllByText(/^(First|Second|Third)$/)
      .map((item) => item.textContent),
  ).toEqual(['First', 'Second', 'Third']);
  expect(screen.getAllByText('20 zł')).toHaveLength(3);
  expect(
    screen.getAllByRole('button', { name: 'Transaction actions' }),
  ).toHaveLength(3);

  rerender(
    createElement(
      IntlProvider,
      { locale: 'en-US', messages: messages['en-US'] },
      createElement(TransactionRows, {
        transactions: [transactions[2]],
        handleEdit: vi.fn(),
        handleDelete: vi.fn(),
      }),
    ),
  );

  expect(
    Array.from(container.querySelectorAll('time')).map((time) => time.dateTime),
  ).toEqual(['2026-10-10']);
  expect(screen.queryByText('First')).toBeNull();
});

const useMobileViewport = (width = 390) => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('max-width') && width < 600,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
};

test('mobile filter drafts are discarded on close and Apply updates the URL', async () => {
  useMobileViewport();
  const user = userEvent.setup();

  await renderHistory();

  await user.click(screen.getByRole('button', { name: 'Filters (0)' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
    'missing',
  );

  expect(screen.getByText('Coffee')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Close' }));
  await user.click(screen.getByRole('button', { name: 'Filters (0)' }));

  expect(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
  ).toHaveProperty('value', '');

  await user.type(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
    'missing',
  );
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Coffee')).toBeNull();
  expect(
    screen.getByText('No matching transactions in this period'),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('q')).toBe('missing');

  await user.click(screen.getByRole('button', { name: 'Filters (1)' }));

  expect(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
  ).toHaveProperty('value', 'missing');

  await user.click(screen.getByRole('button', { name: 'Reset' }));

  expect(screen.queryByText('Coffee')).toBeNull();

  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Filters (1)' }));

  expect(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
  ).toHaveProperty('value', 'missing');

  await user.click(screen.getByRole('button', { name: 'Reset' }));
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Filters (0)' })).toBeTruthy();
});

test('mobile category menu does not edit, while description and amount edit the same record', async () => {
  const user = userEvent.setup();
  const handleEdit = vi.fn();
  const handleCopy = vi.fn();
  const text = '🛒 ES ESTEPONA MP**CARREFOUR very long description';
  renderWithIntl(
    createElement(MobileTransactionItem, {
      transaction: { ...transaction, text, isRecurring: true },
      handleEdit,
      handleCopy,
      handleDelete: vi.fn(),
      tags: ['Family', 'Groceries'],
    }),
  );

  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText('Family')).toBeTruthy();
  expect(screen.getByText('Groceries')).toBeTruthy();
  expect(screen.getByText('20 zł')).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(2);

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));

  expect(handleEdit).not.toHaveBeenCalled();
  expect(
    screen
      .getByRole('button', { name: 'Transaction actions', hidden: true })
      .getAttribute('aria-expanded'),
  ).toBe('true');

  await user.click(
    screen.getByRole('menuitem', { name: 'Repeat transaction' }),
  );

  expect(handleCopy).toHaveBeenCalledExactlyOnceWith(transaction.id);

  await user.click(screen.getByText(text));
  await user.click(screen.getByText('-5 €'));

  expect(handleEdit).toHaveBeenCalledTimes(2);
  expect(handleEdit).toHaveBeenLastCalledWith(transaction.id);
});

test.each([390, 393, 402])(
  'mobile history at %s px selects the mobile layout and opens header actions',
  async (width) => {
    useMobileViewport(width);
    const user = userEvent.setup();

    await renderHistory();
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(mocks.setTransactionId).toHaveBeenCalledWith(null);
    expect(mocks.setTransactionDraft).toHaveBeenCalledWith(null);
    expect(mocks.setIsCopyTransactionFlow).toHaveBeenCalledWith(false);
    expect(mocks.setIsTransactionModalOpen).toHaveBeenCalledWith(true);
    expect(
      screen.getByRole('button', { name: 'Edit transaction: Coffee' }),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(
      screen.getByRole('dialog', { name: 'Import statement' }),
    ).toBeTruthy();
  },
);

test('period balance hides all amounts when collapsed and displays base currency when expanded', async () => {
  const user = userEvent.setup();
  renderWithIntl(createElement(PeriodBalance, { income: 100, expense: 250 }));

  expect(screen.queryByText('-150 €')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Show balance info' }));

  expect(screen.getByText('-150 €')).toBeTruthy();
  expect(screen.getByText('100 €')).toBeTruthy();
  expect(screen.getByText('250 €')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: /Period balance/ }));
  await waitFor(() => expect(screen.queryByText('100 €')).toBeNull());

  expect(screen.queryByText('-150 €')).toBeNull();
});

test('mobile type changes reset the category and applying recurring-only retains the period', async () => {
  useMobileViewport();
  const user = userEvent.setup();

  await renderHistory();
  await user.click(screen.getByRole('button', { name: 'Quarter period' }));

  const selectedPeriod = screen.getByTestId('selected-period').textContent;

  await user.click(screen.getByRole('button', { name: 'Filters (1)' }));
  await user.click(screen.getByRole('combobox', { name: 'Category' }));

  expect(screen.getAllByRole('option', { name: /Gifts/ })).toHaveLength(1);
  expect(screen.queryByRole('option', { name: /Credit Received/ })).toBeNull();

  await user.click(screen.getByRole('option', { name: /Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^income$/i }));

  expect(screen.getByRole('combobox', { name: 'Category' }).textContent).toBe(
    'All categories',
  );

  await user.click(screen.getByRole('checkbox', { name: 'Recurring only' }));
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  expect(screen.getByRole('button', { name: 'Filters (3)' })).toBeTruthy();
  expect(screen.getByTestId('selected-period').textContent).toBe(
    selectedPeriod,
  );
  expect(
    screen.getByText('No matching transactions in this period'),
  ).toBeTruthy();
});

test('mobile income preserves large amounts and unknown categories have a usable menu', async () => {
  const user = userEvent.setup();
  const handleDelete = vi.fn();
  renderWithIntl(
    createElement(MobileTransactionItem, {
      transaction: {
        ...transaction,
        type: 'Income',
        category: '__proto__',
        amount: 105412.48,
        amountDefaultCurrency: 105412.48,
        currency: 'EUR',
      },
      handleEdit: vi.fn(),
      handleDelete,
    }),
  );

  expect(screen.getByText('+105 412.48 €')).toBeTruthy();
  expect(screen.queryByText('20 zł')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Transaction actions' }),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));

  expect(handleDelete).toHaveBeenCalledExactlyOnceWith(transaction.id);
});

test('mobile header actions remain available when loading history fails', async () => {
  useMobileViewport();
  mocks.getTransactions.mockResolvedValue({ error: 'Database error' });

  renderWithIntl(createElement(TransactionList));
  await screen.findByRole('alert');

  expect(screen.getByRole('alert').textContent).toContain(
    'Unable to load transactions',
  );
  expect(screen.getByRole('button', { name: 'Add transaction' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
  expect(screen.queryByText('Coffee')).toBeNull();
});

test('menu supports keyboard navigation and restores focus after Escape', async () => {
  const user = userEvent.setup();
  const handleCopy = vi.fn();
  renderWithIntl(
    createElement(MobileTransactionItem, {
      transaction,
      handleEdit: vi.fn(),
      handleDelete: vi.fn(),
      handleCopy,
    }),
  );
  const trigger = screen.getByRole('button', { name: 'Transaction actions' });

  await user.click(trigger);
  await user.keyboard('{Escape}');

  await waitFor(() => expect(document.activeElement).toBe(trigger));

  await user.click(trigger);
  await user.keyboard('{ArrowDown}{Enter}');

  expect(handleCopy).toHaveBeenCalledExactlyOnceWith(transaction.id);
});

test('saving a shortcut transfers focus from the menu into its dialog', async () => {
  const user = userEvent.setup();
  renderRecent();

  await user.click(screen.getByRole('button', { name: 'Transaction actions' }));
  await user.click(screen.getByRole('menuitem', { name: 'Save as shortcut' }));

  const dialog = screen.getByRole('dialog');

  await waitFor(() =>
    expect(dialog.contains(document.activeElement)).toBe(true),
  );
});

test('desktop filter draft preserves a newer applied search', async () => {
  const user = userEvent.setup();
  const onApply = vi.fn();
  const props = {
    desktop: true,
    creditCardTrackingEnabled: false,
    onClose: vi.fn(),
    onApply,
    value: {
      type: 'all' as const,
      category: 'all' as const,
      recurringOnly: false,
      search: 'old search',
    },
  };
  const renderDialog = (search: string) =>
    createElement(
      IntlProvider,
      { locale: 'en-US', messages: messages['en-US'] },
      createElement(HistoryFiltersSheet, {
        ...props,
        value: { ...props.value, search },
      }),
    );
  const view = render(renderDialog('old search'));

  await user.click(screen.getByRole('checkbox', { name: 'Recurring only' }));
  view.rerender(renderDialog('new search'));
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  expect(onApply).toHaveBeenCalledExactlyOnceWith({
    ...props.value,
    recurringOnly: true,
    search: 'new search',
  });
});

test('desktop tag filters update the URL and net summary, then reset', async () => {
  const user = userEvent.setup();
  await renderHistory();

  await user.click(screen.getByRole('combobox', { name: 'Tags' }));
  await user.click(await screen.findByRole('option', { name: 'Trip' }));

  await user.keyboard('{Escape}');

  expect(screen.getByRole('combobox', { name: 'Tags' }).textContent).toBe(
    'Trip',
  );
  await waitFor(() => expect(screen.queryByText('Coffee')).toBeNull());
  expect(screen.getByText('Net total for matching transactions:')).toBeTruthy();
  expect(screen.getByText('+0.00 €')).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('tag')).toBe('trip');

  await user.click(
    screen.getByRole('button', { name: 'Reset search and filters' }),
  );

  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Tags' }).textContent).toBe(
    'All tags',
  );
  expect(screen.queryByText('Net total for matching transactions:')).toBeNull();
});

test('mobile reset clears applied URL filters and disappears', async () => {
  useMobileViewport();
  const user = userEvent.setup();

  await renderHistory();

  expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Filters (0)' }));

  expect(screen.getByRole('button', { name: 'Reset' })).toHaveProperty(
    'disabled',
    true,
  );

  await user.type(
    screen.getByRole('textbox', { name: 'Search by description or amount' }),
    'missing',
  );

  expect(screen.getByRole('button', { name: 'Reset' })).toHaveProperty(
    'disabled',
    false,
  );

  await user.click(screen.getByRole('button', { name: 'Reset' }));

  expect(screen.getByRole('button', { name: 'Reset' })).toHaveProperty(
    'disabled',
    true,
  );

  await user.click(screen.getByRole('button', { name: 'INCOME' }));
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  expect(screen.queryByText('Coffee')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Reset' }));

  expect(screen.getByText('Coffee')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Filters (0)' })).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get('type')).toBe(null);
});

test.each([true, false])(
  'mobile history shows payment progress even for a stopped series (active=%s)',
  (active) => {
    renderWithIntl(
      createElement(MobileTransactionItem, {
        transaction: {
          ...transaction,
          isRecurring: active,
          recurringSeriesId: 'series',
          recurrenceEndMode: 'count',
          recurringPaymentNumber: 3,
          recurringPaymentCount: 10,
        },
        handleEdit: vi.fn(),
        handleCopy: vi.fn(),
        handleDelete: vi.fn(),
      }),
    );

    expect(screen.getByText('Payment 3 of 10')).toBeTruthy();
  },
);

test.each([true, false])(
  'desktop and mobile rows mark only revealed surprises (gift=%s)',
  (gift) => {
    const props = {
      transaction: { ...transaction, hiddenUntil: gift ? new Date(0) : null },
      handleEdit: vi.fn(),
      handleCopy: vi.fn(),
      handleDelete: vi.fn(),
    };

    renderWithIntl(createElement(TransactionItem, props));
    renderWithIntl(createElement(MobileTransactionItem, props));

    expect(screen.queryAllByRole('img', { name: 'Surprise' })).toHaveLength(
      gift ? 2 : 0,
    );
  },
);

test('recurring page keeps header actions available with no transactions', async () => {
  const user = userEvent.setup();
  renderWithIntl(createElement(RecurringTransactionsList));

  expect(
    await screen.findByText(/No recurring transactions found/),
  ).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Recurring Transactions' }),
  ).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Add transaction' }));

  expect(mocks.setIsTransactionModalOpen).toHaveBeenCalledWith(true);

  await user.click(screen.getByRole('button', { name: 'Import' }));

  expect(screen.getByRole('dialog', { name: 'Import statement' })).toBeTruthy();
});
