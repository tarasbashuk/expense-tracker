import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/mcp/route';
import { GET } from '@/app/.well-known/oauth-protected-resource/api/mcp/route';
import { encrypt, encryptFloat } from '@/lib/crypto';

const { verify, findMany, settings, getUser, categories, tags } = vi.hoisted(
  () => ({
    categories: vi.fn(),
    tags: vi.fn(),
    verify: vi.fn(),
    findMany: vi.fn(),
    settings: vi.fn(),
    getUser: vi.fn(),
  }),
);

vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: async () => ({
    idPOAuthAccessToken: { verify },
    users: { getUser },
  }),
}));

vi.mock('@/lib/db', () => ({
  db: {
    customCategory: { findMany: categories },
    tag: { findMany: tags },
    transaction: { findMany },
    settings: { findUniqueOrThrow: settings },
  },
}));

const grant = {
  subject: 'user_owner',
  clientId: 'client',
  scopes: ['profile'],
  expired: false,
  revoked: false,
};
const period = { start: '2026-01-01', end: '2026-01-31' };

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://tracker.example');
  vi.stubEnv('MCP_CLERK_ISSUER', 'https://clerk.example');
  vi.stubEnv('MCP_CLERK_USER_ID', grant.subject);
  vi.stubEnv('MCP_OAUTH_CLIENT_ID', grant.clientId);
  verify.mockResolvedValue(grant);
  settings.mockResolvedValue({ defaultCurrency: 'EUR', initialAmount: 10 });
  findMany.mockResolvedValue([
    { type: 'Expense', category: 'Food', amountDefaultCurrency: 3 },
  ]);
});

function rpc(method: string, params = {}, auth = true) {
  return POST(
    new Request('https://tracker.example/api/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        ...(auth && { authorization: 'Bearer test' }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
}

async function call(name: string, args = {}) {
  const response = await rpc('tools/call', { name, arguments: args });
  const body = await response.json();

  expect(body.result?.isError, JSON.stringify(body)).toBeFalsy();

  return JSON.parse(body.result.content[0].text);
}

it('advertises OAuth without exposing account information', async () => {
  const response = await rpc('tools/list', {}, false);
  const metadata = await GET().json();

  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain(
    '/.well-known/oauth-protected-resource/api/mcp',
  );
  expect(metadata.resource).toBe('https://tracker.example/api/mcp');
  expect(JSON.stringify(metadata)).not.toContain(grant.subject);
  expect(verify).not.toHaveBeenCalled();
});

it('stays disabled without an owner', async () => {
  vi.stubEnv('MCP_CLERK_USER_ID', '');

  const response = await rpc('tools/list');

  expect(response.status).toBe(404);
});

it.each([
  { subject: 'other' },
  { clientId: 'other' },
  { scopes: [] },
  { revoked: true },
  { expired: true },
])('rejects unauthorized grants %o', async (change) => {
  verify.mockResolvedValue({ ...grant, ...change });

  const response = await rpc('tools/list');

  expect([401, 403]).toContain(response.status);
  expect(settings).not.toHaveBeenCalled();
});

it('lists seven read-only tools', async () => {
  const response = await rpc('tools/list');
  const { result } = await response.json();

  expect(result.tools).toHaveLength(7);
  expect(result.tools).toEqual(
    Array(7).fill(
      expect.objectContaining({
        annotations: expect.objectContaining({ readOnlyHint: true }),
      }),
    ),
  );
});

it('rejects owner overrides and backwards dates', async () => {
  for (const args of [
    { ...period, userId: 'other' },
    { ...period, end: '2025-01-01' },
  ]) {
    const response = await rpc('tools/call', {
      name: 'get_summary',
      arguments: args,
    });
    const body = await response.json();

    expect(body.error || body.result.isError).toBeTruthy();
    expect(settings).not.toHaveBeenCalled();
  }
});

it('explains ledger semantics on initialization and returns only owner context', async () => {
  categories.mockResolvedValue([
    { id: 'a', name: 'Coffee', type: 'Expense', archived: false },
  ]);
  tags.mockResolvedValue([{ name: 'Work' }]);

  const response = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });
  const { result } = await response.json();
  const context = await call('get_app_context');

  expect(result.instructions).toContain('no separate accounts');
  expect(context.instructions).toBe(result.instructions);
  expect(context.categories.Expense).toContain('rent');
  expect(context.customCategories[0].key).toBe('custom:a');
  expect(context.tags).toEqual(['Work']);
  expect(context.currency).toBe('EUR');

  for (const query of [categories, tags]) {
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: grant.subject } }),
    );
  }

  expect(findMany).not.toHaveBeenCalled();
});

it.each([
  ['2026-01-15T09:59:59.999Z', false],
  ['2026-01-15T10:00:00.000Z', true],
  ['2026-01-15T10:00:00.001Z', true],
] as const)(
  'uses server time for surprise visibility at %s',
  async (now, revealed) => {
    const hiddenUntil = new Date('2026-01-15T10:00:00Z');
    const row = {
      hiddenUntil,
      date: new Date(period.start),
      text: 'Surprise',
      amount: 5,
      amountDefaultCurrency: 5,
    };

    findMany.mockImplementation(({ where, select }) => {
      const cutoff = where.AND[0].OR[1].hiddenUntil.lte;

      return hiddenUntil <= cutoff
        ? [{ ...row, hiddenUntil: select.hiddenUntil ? hiddenUntil : null }]
        : [];
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));

    try {
      const result = await call('get_transactions', period);

      expect(result.transactions).toHaveLength(revealed ? 1 : 0);

      if (revealed) {
        expect(result.transactions[0]).toMatchObject({
          revealedSurprise: true,
          text: 'Surprise',
        });
        expect(result.transactions[0]).not.toHaveProperty('hiddenUntil');
      }
    } finally {
      vi.useRealTimers();
    }
  },
);

it('includes unrevealed expenses in app totals only', async () => {
  const visible = {
    type: 'Expense',
    category: 'rent',
    amountDefaultCurrency: 3,
  };
  const hidden = { type: 'Expense', amountDefaultCurrency: 2 };

  findMany.mockImplementation(({ where }) =>
    where.AND ? [visible] : [visible, hidden],
  );

  const balance = await call('get_balance');
  const summary = await call('get_summary', period);
  const filtered = await call('get_summary', { ...period, category: 'rent' });

  expect(balance).toMatchObject({ initialAmount: '10.00', balance: '5.00' });
  expect(summary).toMatchObject({ expenses: '5.00', scope: 'all' });
  expect(filtered).toMatchObject({ expenses: '3.00', scope: 'visible' });

  for (const [query] of findMany.mock.calls.slice(0, 2)) {
    expect(query.where.userId).toBe(grant.subject);
    expect(query.select).toMatchObject({
      category: false,
      text: false,
      date: false,
    });
  }
});

it('uses the app forecast total while withholding unrevealed categories', async () => {
  findMany.mockResolvedValue([
    { category: 'rent', amountDefaultCurrency: 120, hiddenUntil: null },
    {
      category: 'private',
      amountDefaultCurrency: 60,
      hiddenUntil: new Date(Date.now() + 86400000),
    },
  ]);

  const forecast = await call('get_monthly_forecast');

  expect(forecast.monthlyAverage).toBe('15.00');
  expect(forecast.categories).toEqual([
    { label: 'Expense/rent', amount: '10.00' },
  ]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        userId: grant.subject,
        type: 'Expense',
      }),
    }),
  );
});

it('limits breakdowns and lists to visible owner data', async () => {
  const summary = await call('get_summary', period);
  const balance = await call('get_balance');
  const stats = await call('get_category_stats', period);

  findMany.mockResolvedValue([]);

  await call('get_recurring_transactions');
  await call('get_transactions', period);

  expect(summary.net).toBe('-3.00');
  expect(balance.balance).toBe('7.00');
  expect(stats.categories[0].amount).toBe('3.00');
  expect(findMany).toHaveBeenCalledTimes(5);

  for (const [query] of findMany.mock.calls.slice(2)) {
    expect(query.where).toMatchObject({
      userId: grant.subject,
      AND: [
        {
          OR: [
            { hiddenUntil: null },
            { hiddenUntil: { lte: expect.any(Date) } },
          ],
        },
      ],
    });
  }
});

it('decrypts only requested transaction fields and paginates', async () => {
  settings.mockResolvedValue({ encryptData: true, defaultCurrency: 'EUR' });
  getUser.mockResolvedValue({ primaryEmailAddressId: 'key' });
  const amount = encryptFloat(8, 'key');

  findMany.mockResolvedValue([
    {
      date: new Date(period.start),
      text: encrypt('Lunch', 'key'),
      amount,
      amountDefaultCurrency: amount,
      userId: grant.subject,
    },
    {},
  ]);

  const result = await call('get_transactions', { ...period, limit: 1 });

  expect(result.transactions).toEqual([
    {
      date: period.start,
      text: 'Lunch',
      amount: '8.00',
      amountDefaultCurrency: '8.00',
    },
  ]);
  expect(result.nextOffset).toBe(1);
  expect(getUser).toHaveBeenCalledWith(grant.subject);
});
