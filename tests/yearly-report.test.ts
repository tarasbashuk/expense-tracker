import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { processYearlyReportForUsers } from '@/app/api/cron/yearly-report/processYearlyReport';
import { transaction } from './fixtures';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  sendMail: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: { transaction: mocks } }));
vi.mock('@/lib/customCategoryLabels', () => ({
  customCategoryLabels: async () => ({}),
}));
vi.mock('@sentry/nextjs', () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@clerk/nextjs/server', () => ({ clerkClient: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => mocks } }));
vi.mock('openai', () => ({
  default: class {
    responses = mocks;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('APP_EMAIL', 'test@example.org');
  vi.stubEnv('APP_EMAIL_PASS', 'test');
  vi.stubEnv('OPENAI_API_KEY', 'test');
  vi.stubEnv('MONTHLY_REPORT_AI_ENABLED', 'true');
  vi.stubEnv('YEARLY_REPORT_AI_ENABLED', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function report(creditCardTrackingEnabled: boolean) {
  const user = {
    clerkUserId: 'test',
    email: 'test@example.org',
    firstName: null,
    lastName: null,
    settings: {
      defaultCurrency: null,
      language: 'UKR',
      encryptData: false,
      creditCardTrackingEnabled,
    },
  };

  await processYearlyReportForUsers([user], Date.now() + 30000);

  expect(mocks.sendMail).toHaveBeenCalledOnce();

  return mocks.sendMail.mock.calls[0][0].html as string;
}

test.each([true, false])(
  'credit tracking %s affects only the count',
  async (enabled) => {
    mocks.findMany.mockResolvedValue([
      transaction({ category: 'creditReceived', type: 'Income', text: 'loan' }),
      transaction({ category: 'CCRepayment', text: 'repayment' }),
      transaction({ category: 'donations', text: 'smaller gift' }),
      transaction({
        category: 'donations',
        text: 'larger gift',
        amountDefaultCurrency: 25,
      }),
      transaction({ category: 'salary', type: 'Income', text: 'payday' }),
    ]);
    mocks.create.mockResolvedValue({
      status: 'completed',
      output_text: 'Рік <2026>',
    });

    const html = await report(enabled);

    expect(html).toContain('Donations: 2');
    expect(html).toMatch(
      new RegExp(
        `Transactions</h3>\\s*<div class="value">${enabled ? 5 : 3}</div>`,
      ),
    );
    expect(html).toContain('larger gift');
    expect(html).not.toMatch(/smaller gift|loan|repayment/i);
    expect(html).toContain('Рік &lt;2026&gt;');
    const request = mocks.create.mock.calls[0][0];

    expect(request.instructions).toContain('Ukrainian');
    expect(request.input).not.toContain('payday');
    expect(JSON.parse(request.input)).toMatchObject({
      totalExpenses: 35,
      totalIncomes: 10,
      expenses: [{ total: 35, count: 2 }],
    });
  },
);

test('keeps ten distinct categories in descending order when AI fails', async () => {
  mocks.findMany.mockResolvedValue(
    Array.from({ length: 11 }, (_, i) =>
      transaction({
        category: 'category-' + i,
        text: 'purchase-' + i,
        amountDefaultCurrency: i + 1,
      }),
    ),
  );
  mocks.create.mockRejectedValue(new Error('offline'));

  const html = await report(false);

  expect(html.match(/purchase-\d+/g)).toEqual(
    Array.from({ length: 10 }, (_, i) => 'purchase-' + (10 - i)),
  );
  expect(html).not.toContain('AI Year in Review');
});
