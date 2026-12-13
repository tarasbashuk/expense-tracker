import { createHash, createHmac } from 'node:crypto';
import { auth } from '@clerk/nextjs/server';
import type { Prisma } from '@prisma/client';
import { visibleTransactions } from './surprises';

export function codeDigest(sessionId: string, code: string) {
  const key = process.env.CLERK_SECRET_KEY;

  if (!key) throw new Error('Missing signing key');

  return createHmac('sha256', key)
    .update(`surprise:${sessionId}:${code}`)
    .digest('hex');
}

export function tokenDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function transactionAccess(
  userId: string,
  token?: string,
): Promise<Pick<Prisma.TransactionWhereInput, 'OR' | 'hiddenUntil' | 'user'>> {
  if (token === undefined) return visibleTransactions();

  const session = await auth();

  if (
    session.userId !== userId ||
    !session.sessionId ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    throw new Error('surprise.expired');
  }

  const now = new Date();

  return {
    hiddenUntil: { gt: now },
    user: {
      surpriseAccess: {
        sessionId: session.sessionId,
        tokenHash: tokenDigest(token),
        expiresAt: { gt: now },
      },
    },
  };
}
