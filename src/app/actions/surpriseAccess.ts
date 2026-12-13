'use server';

import { randomBytes, randomInt } from 'node:crypto';
import { auth, currentUser } from '@clerk/nextjs/server';
import { db } from '@/lib/db';
import {
  codeDigest,
  tokenDigest,
  transactionAccess,
} from '@/lib/surpriseAccess';
import { sendSurpriseEmail } from '@/lib/surpriseEmail';
import { decrypt, decryptFloat } from '@/lib/crypto';

const minute = 60_000;

async function account() {
  const { userId, sessionId } = await auth();

  if (!userId || !sessionId) throw new Error('Missing session');

  const user = await currentUser();

  if (user?.id !== userId) throw new Error('Missing account');

  const recipients = [
    ...new Set(
      user.emailAddresses
        .filter((entry) => entry.verification?.status === 'verified')
        .map((entry) => entry.emailAddress.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const settings = await db.settings.findUniqueOrThrow({
    where: { clerkUserId: userId },
  });

  return {
    userId,
    sessionId,
    recipients,
    ukrainian: settings.language === 'UKR',
  };
}

export async function requestSurpriseCode() {
  try {
    const { userId, sessionId, recipients, ukrainian } = await account();
    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const codeHash = codeDigest(sessionId, code);
    const requestedAt = new Date();

    const reserved = await db.$transaction(
      async (tx) => {
        const row = await tx.surpriseAccess.findUnique({ where: { userId } });
        const inWindow =
          row &&
          row.windowStart.getTime() > requestedAt.getTime() - 60 * minute;

        if (
          row &&
          (requestedAt.getTime() - row.requestedAt.getTime() < minute ||
            (inWindow && row.requests >= 5))
        ) {
          return false;
        }

        const data = {
          sessionId,
          requestedAt,
          windowStart: inWindow ? row.windowStart : requestedAt,
          requests: inWindow ? row.requests + 1 : 1,
          attempts: 0,
          codeHash: null,
          tokenHash: null,
          expiresAt: new Date(requestedAt.getTime() + 10 * minute),
        };

        await tx.surpriseAccess.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
        });

        return true;
      },
      { isolationLevel: 'Serializable' },
    );

    if (!reserved) return { error: 'surprise.limit' };

    await sendSurpriseEmail(recipients, ukrainian, code);

    const activated = await db.surpriseAccess.updateMany({
      where: { userId, sessionId, requestedAt },
      data: { codeHash },
    });

    return activated.count ? {} : { error: 'surprise.badCode' };
  } catch {
    return { error: 'surprise.failed' };
  }
}

export async function confirmSurpriseCode(code: string) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code))
    return { error: 'surprise.badCode' };

  try {
    const { userId, sessionId, recipients, ukrainian } = await account();
    const where = {
      userId,
      sessionId,
      expiresAt: { gt: new Date() },
      attempts: { lt: 5 },
    };
    const codeHash = codeDigest(sessionId, code);
    const token = randomBytes(32).toString('hex');
    const pending = tokenDigest('pending:' + token);
    const consumed = await db.surpriseAccess.updateMany({
      where: { ...where, codeHash },
      data: { codeHash: null, tokenHash: pending },
    });

    if (!consumed.count) {
      await db.surpriseAccess.updateMany({
        where: { ...where, codeHash: { not: null } },
        data: { attempts: { increment: 1 } },
      });

      return { error: 'surprise.badCode' };
    }

    await sendSurpriseEmail(recipients, ukrainian);

    const expiresAt = new Date(Date.now() + 5 * minute);
    const granted = await db.surpriseAccess.updateMany({
      where: { userId, sessionId, codeHash: null, tokenHash: pending },
      data: { tokenHash: tokenDigest(token), expiresAt },
    });

    if (!granted.count) return { error: 'surprise.expired' };

    return { token, expiresAt: expiresAt.getTime() };
  } catch {
    return { error: 'surprise.failed' };
  }
}

export async function closeSurpriseAccess(token: string) {
  const { userId, sessionId } = await auth();

  if (!userId || !sessionId || typeof token !== 'string') return;

  await db.surpriseAccess.updateMany({
    where: { userId, sessionId, tokenHash: tokenDigest(token) },
    data: { tokenHash: null },
  });
}

export async function getSurprises(token: string) {
  try {
    const user = await currentUser();

    if (!user || !token) return { error: 'surprise.expired' };

    const userId = user.id;
    const access = await transactionAccess(userId, token);
    const settings = await db.settings.findUniqueOrThrow({
      where: { clerkUserId: userId },
    });
    const key = user.primaryEmailAddressId;

    if (settings.encryptData && !key) return { error: 'surprise.failed' };

    const rows = await db.transaction.findMany({
      where: { userId, CCExpenseTransactionId: null, ...access },
      include: { tags: { where: { userId } } },
      orderBy: { hiddenUntil: 'asc' },
    });

    const transactions =
      settings.encryptData && key
        ? rows.map((row) => ({
            ...row,
            text: decrypt(row.text, key),
            amount: decryptFloat(row.amount, key),
            amountDefaultCurrency: decryptFloat(row.amountDefaultCurrency, key),
          }))
        : rows;

    return { transactions };
  } catch {
    return { error: 'surprise.failed' };
  }
}
