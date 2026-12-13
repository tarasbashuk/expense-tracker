import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  closeSurpriseAccess,
  confirmSurpriseCode,
  getSurprises,
  requestSurpriseCode,
} from '@/app/actions/surpriseAccess';
import { codeDigest, tokenDigest } from '@/lib/surpriseAccess';
import deleteTransaction from '@/app/actions/deleteTransaction';
import { sendSurpriseEmail } from '@/lib/surpriseEmail';
import { transaction } from './fixtures';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  mail: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: mocks.auth,
  currentUser: async () => ({
    id: 'owner',
    emailAddresses: [
      { emailAddress: 'One@example.org', verification: { status: 'verified' } },
      { emailAddress: 'one@example.org', verification: { status: 'verified' } },
      { emailAddress: 'two@example.org', verification: { status: 'verified' } },
      {
        emailAddress: 'other@example.org',
        verification: { status: 'unverified' },
      },
    ],
  }),
}));

vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail: mocks.mail }) },
}));

vi.mock('@/lib/db', () => ({
  db: {
    settings: { findUniqueOrThrow: async () => ({ language: 'UKR' }) },
    transaction: { findMany: mocks.findMany },
    surpriseAccess: { updateMany: mocks.updateMany },
    $transaction: (callback: Function) =>
      callback({ surpriseAccess: mocks, transaction: mocks }),
  },
}));

const now = new Date('2026-12-13T10:00:00Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.resetAllMocks();
  vi.stubEnv('CLERK_SECRET_KEY', 'test-key');
  vi.stubEnv('APP_EMAIL', 'account@example.org');
  vi.stubEnv('APP_EMAIL_PASS', 'mock');
  mocks.auth.mockResolvedValue({ userId: 'owner', sessionId: 'session' });
  mocks.mail.mockResolvedValue({ accepted: ['recipient'] });
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

test('sends individual codes only to verified addresses and stores a digest for ten minutes', async () => {
  const result = await requestSurpriseCode();
  const code = mocks.mail.mock.calls[0][0].text.match(/\d{6}/)[0];

  expect(result).toEqual({});
  expect(mocks.mail.mock.calls.map(([mail]) => mail.to)).toEqual([
    'one@example.org',
    'two@example.org',
  ]);
  expect(mocks.mail.mock.calls[1][0].text).toContain(code);
  expect(mocks.upsert.mock.calls[0][0].create).toMatchObject({
    attempts: 0,
    requests: 1,
    codeHash: null,
    tokenHash: null,
    expiresAt: new Date(now.getTime() + 600000),
  });
  expect(mocks.updateMany.mock.calls[0][0].data).toEqual({
    codeHash: codeDigest('session', code),
  });
});

test.each([
  [1, 59000],
  [5, 120000],
])('limits requests after %i sends and %i ms', async (requests, elapsed) => {
  const requestedAt = new Date(now.getTime() - elapsed);
  mocks.findUnique.mockResolvedValue({
    requests,
    windowStart: requestedAt,
    requestedAt,
  });

  const result = await requestSurpriseCode();

  expect(result.error).toBe('surprise.limit');
  expect(mocks.mail).not.toHaveBeenCalled();
});

test('a failed delivery never activates a code or grants access', async () => {
  mocks.mail.mockRejectedValue(new Error('offline'));

  const result = await requestSurpriseCode();

  expect(result.error).toBe('surprise.failed');
  expect(mocks.updateMany).not.toHaveBeenCalled();

  const confirmation = await confirmSurpriseCode('123456');

  expect(confirmation.token).toBeUndefined();
  expect(mocks.updateMany).toHaveBeenCalledTimes(1);
});

test('a failed or replayed code counts against the active challenge without granting access', async () => {
  mocks.updateMany.mockResolvedValue({ count: 0 });

  const result = await confirmSurpriseCode('123456');

  expect(result.error).toBe('surprise.badCode');
  expect(mocks.mail).not.toHaveBeenCalled();
  expect(mocks.updateMany.mock.calls[1][0]).toMatchObject({
    where: {
      userId: 'owner',
      sessionId: 'session',
      attempts: { lt: 5 },
      expiresAt: { gt: now },
    },
    data: { attempts: { increment: 1 } },
  });
});

test('consumes once, notifies both recipients, scopes reads and revokes the exact grant', async () => {
  mocks.findMany.mockResolvedValue([transaction()]);

  const result = await confirmSurpriseCode('012345');

  expect(result.expiresAt).toBe(now.getTime() + 300000);
  expect(mocks.mail).toHaveBeenCalledTimes(2);
  expect(mocks.mail.mock.calls[0][0].text).not.toContain('012345');
  expect(mocks.updateMany.mock.calls[0][0]).toMatchObject({
    where: {
      codeHash: codeDigest('session', '012345'),
      attempts: { lt: 5 },
      expiresAt: { gt: now },
    },
    data: { codeHash: null },
  });

  const token = result.token!;
  const tokenHash = tokenDigest(token);

  await getSurprises(token);

  expect(mocks.findMany.mock.calls[0][0].where).toEqual({
    userId: 'owner',
    CCExpenseTransactionId: null,
    hiddenUntil: { gt: now },
    user: {
      surpriseAccess: {
        sessionId: 'session',
        tokenHash,
        expiresAt: { gt: now },
      },
    },
  });

  await closeSurpriseAccess(token);

  expect(mocks.updateMany).toHaveBeenLastCalledWith({
    where: { userId: 'owner', sessionId: 'session', tokenHash },
    data: { tokenHash: null },
  });
});

test('deleting a gift and its credit counterpart requires the same unexpired session grant', async () => {
  const token = 'a'.repeat(64);

  const result = await deleteTransaction('gift', token);

  expect(result.message).toBe('Transaction deleted');

  for (const action of [mocks.delete, mocks.deleteMany]) {
    expect(action.mock.calls[0][0].where).toMatchObject({
      userId: 'owner',
      hiddenUntil: { gt: now },
      user: {
        surpriseAccess: {
          sessionId: 'session',
          expiresAt: { gt: now },
          tokenHash: tokenDigest(token),
        },
      },
    });
  }
});

test('missing session cannot issue a code or fetch hidden rows', async () => {
  mocks.auth.mockResolvedValue({ userId: 'owner', sessionId: null });

  const requested = await requestSurpriseCode();
  const response = await getSurprises('a'.repeat(64));

  expect(requested.error).toBeTruthy();
  expect(response.transactions).toBeUndefined();
  expect(mocks.mail).not.toHaveBeenCalled();
  expect(mocks.findMany).not.toHaveBeenCalled();
});

test.each([
  {
    ukrainian: true,
    lang: 'uk',
    subject: 'Код підтвердження Expense Tracker',
    expiry: '10 хвилин',
    notice: '5 хвилин',
  },
  {
    ukrainian: false,
    lang: 'en',
    subject: 'Expense Tracker verification code',
    expiry: '10 minutes',
    notice: '5 minutes',
  },
])(
  'renders matching plain text and HTML emails in $lang',
  async ({ ukrainian, lang, subject, expiry, notice }) => {
    const recipients = ['test@example.org'];

    await sendSurpriseEmail(recipients, ukrainian, '012345');
    await sendSurpriseEmail(recipients, ukrainian);

    const [[request], [confirmation]] = mocks.mail.mock.calls;

    expect(request.subject).toBe(`012345 — ${subject}`);
    expect(request.html).toContain(`<html lang="${lang}">`);
    expect(request.html).toContain('>012345</div>');
    expect(request.text).toContain('012345');

    for (const format of ['html', 'text']) {
      expect(request[format]).toContain(expiry);
      expect(confirmation[format]).toContain(notice);
    }

    expect(JSON.stringify(confirmation)).not.toContain('012345');
  },
);
