'use server';
import { transactionAccess } from '@/lib/surpriseAccess';
import { validateTransactionCategory } from '@/lib/categoryOwnership';
import { ownedTagConnections } from '@/lib/tagOwnership';
import { revalidatePath } from 'next/cache';
import { currentUser } from '@clerk/nextjs/server';
import { db } from '@/lib/db';
import { TransactionType } from '@prisma/client';
import { Transaction } from '@/lib/tags';
import { IncomeCategory, TransactionFormData } from '@/constants/types';
import { decrypt, decryptFloat, encrypt, encryptFloat } from '@/lib/crypto';
import { prepareRecurringSeries } from '@/lib/recurringSeries';
import { isCreditCardCategory } from '@/constants/constants';

interface TransactionResult {
  hidden?: boolean;
  data?: Transaction;
  error?: string;
}

export async function addUpdateTransaction(
  formData: TransactionFormData,
  isDefaultAmountRequired: boolean,
  transactionId?: string,
): Promise<TransactionResult> {
  const accessToken = formData.accessToken;
  const hiddenUntil = formData.hiddenUntil;

  if (accessToken !== undefined && (!transactionId || !hiddenUntil)) {
    return { error: 'surprise.invalid' };
  }

  if (
    hiddenUntil !== undefined &&
    (!(hiddenUntil instanceof Date) ||
      !(hiddenUntil.getTime() > Date.now()) ||
      formData.isRecurring)
  ) {
    return { error: 'surprise.invalid' };
  }

  const tagIds = formData.tagIds;
  const isLastDayOfMonth = formData.isLastDayOfMonth;
  const recurrenceEndMode = formData.recurrenceEndMode;
  const recurringPaymentCount = formData.recurringPaymentCount;
  // Accept only editable scalar fields; never trust client-supplied relations or ownership.
  formData = {
    hiddenUntil,
    text: formData.text,
    date: formData.date,
    amount: formData.amount,
    category: formData.category,
    currency: formData.currency,
    type: formData.type,
    amountDefaultCurrency: formData.amountDefaultCurrency,
    isCreditTransaction: formData.isCreditTransaction,
    isRecurring: formData.isRecurring,
    recurringEndDate: formData.recurringEndDate,
  };

  const {
    text,
    date,
    amount,
    category,
    currency,
    amountDefaultCurrency,
    isRecurring,
    recurringEndDate,
  } = formData;

  // const { userId } = auth();
  const user = await currentUser();
  const userId = user?.id;
  const encryptKey = user?.primaryEmailAddressId;

  if (
    !text ||
    !amount ||
    !category ||
    !currency ||
    !date ||
    (isDefaultAmountRequired && !amountDefaultCurrency)
  ) {
    return { error: 'Category, text or amount is missing' };
  }

  // Validation for recurring transactions
  if (
    isRecurring &&
    recurrenceEndMode !== 'count' &&
    recurringEndDate &&
    recurringEndDate < date
  ) {
    return { error: 'End date must be on or after start date' };
  }

  if (!userId) {
    return { error: 'User not found' };
  }

  // Credit-card tracking can be disabled without rewriting legacy records.
  const settings = await db.settings.findUnique({
    where: { clerkUserId: userId },
    select: { encryptData: true, creditCardTrackingEnabled: true },
  });

  if (!settings) {
    return { error: 'User settings not found' };
  }

  const access = await transactionAccess(userId, accessToken);

  const existingTransaction = transactionId
    ? await db.transaction.findFirst({
        where: { id: transactionId, userId, ...access },
      })
    : null;

  if (transactionId && !existingTransaction) {
    return {
      error: accessToken ? 'surprise.expired' : 'Transaction not found',
    };
  }

  formData.isCreditTransaction = settings.creditCardTrackingEnabled
    ? formData.isCreditTransaction
    : Boolean(existingTransaction?.isCreditTransaction);

  if (
    !settings.creditCardTrackingEnabled &&
    isCreditCardCategory(formData.category) &&
    existingTransaction?.category !== formData.category
  ) {
    return { error: 'Credit card accounting is disabled' };
  }

  const shouldEncrypt = Boolean(settings.encryptData && encryptKey);

  let amountDefaultCurrencyValue = amountDefaultCurrency || amount;
  let creditIncomeText = `Credit income for: ${text}`;
  const isCreditExpenseTransaction =
    formData.isCreditTransaction && formData.type === TransactionType.Expense;

  // When editing transaction in the default amount we need to set value manually
  if (!isDefaultAmountRequired && transactionId) {
    amountDefaultCurrencyValue = amount;
  }

  if (shouldEncrypt && encryptKey) {
    formData.amount = encryptFloat(formData.amount, encryptKey);
    formData.text = encrypt(formData.text, encryptKey);
    creditIncomeText = encrypt(creditIncomeText, encryptKey);
    amountDefaultCurrencyValue = encryptFloat(
      amountDefaultCurrencyValue,
      encryptKey,
    );
  }

  try {
    const transactionData = await db.$transaction(
      async (tx) => {
        await validateTransactionCategory(tx, userId, category, formData.type, {
          existingCategory: existingTransaction?.category,
        });

        const tags = await ownedTagConnections(tx, userId, tagIds);
        // Read series state inside the same serializable transaction as its updates.
        const current = transactionId
          ? await tx.transaction.findFirst({
              where: { id: transactionId, userId, ...access },
            })
          : null;

        if (transactionId && !current) throw new Error('Transaction not found');

        if (
          hiddenUntil &&
          (current?.recurringSeriesId ||
            current?.isRecurring ||
            current?.CCExpenseTransactionId)
        ) {
          throw new Error('surprise.invalid');
        }

        const recurrence = await prepareRecurringSeries(
          tx,
          userId,
          {
            ...formData,
            recurrenceEndMode,
            isLastDayOfMonth,
            recurringPaymentCount,
          },
          current,
        );

        let transactionData;

        if (transactionId) {
          transactionData = await tx.transaction.update({
            include: { tags: true },
            where: {
              id: transactionId,
              userId,
              ...access,
            },
            data: {
              ...formData,
              amountDefaultCurrency: amountDefaultCurrencyValue,
              tags: { set: tags },
              ...recurrence,
            },
          });

          const expenseTransaction = await tx.transaction.findUnique({
            where: {
              CCExpenseTransactionId: transactionId,
              userId,
            },
          });
          const isExpenseTransactionExist = expenseTransaction !== null;

          const transactionBecomeNonCredit =
            !formData.isCreditTransaction && isExpenseTransactionExist;

          //If CC is used we update a credit income transaction under the hood
          if (isCreditExpenseTransaction && !transactionBecomeNonCredit) {
            // This could happen when a user first create a non-credit transaction, but than change it to a credit one
            if (isExpenseTransactionExist) {
              await tx.transaction.update({
                where: {
                  CCExpenseTransactionId: transactionId,
                  isRecurring: false,
                  recurringEndDate: null,
                  userId,
                },
                data: {
                  hiddenUntil,
                  currency: formData.currency,
                  amount: formData.amount,
                  date: formData.date,
                  text: creditIncomeText,
                  amountDefaultCurrency: amountDefaultCurrencyValue,
                },
              });
            } else {
              await tx.transaction.create({
                data: {
                  ...formData,
                  userId,
                  category: IncomeCategory.CreditReceived,
                  type: TransactionType.Income,
                  text: creditIncomeText,
                  CCExpenseTransactionId: transactionId,
                  isRecurring: false,
                  recurringEndDate: null,
                  amountDefaultCurrency: amountDefaultCurrencyValue,
                },
              });
            }
          }

          // if a user change transaction for a non-credit we need to delete income counterpart
          if (transactionBecomeNonCredit) {
            await tx.transaction.delete({
              where: {
                CCExpenseTransactionId: transactionId,
                userId,
              },
            });
          }
        } else {
          transactionData = await tx.transaction.create({
            include: { tags: true },
            data: {
              ...formData,
              userId,
              amountDefaultCurrency: amountDefaultCurrencyValue,
              tags: { connect: tags },
              ...recurrence,
            },
          });

          //If CC is used we create a credit income transaction under the hood
          if (isCreditExpenseTransaction) {
            await tx.transaction.create({
              data: {
                ...formData,
                userId,
                category: IncomeCategory.CreditReceived,
                type: TransactionType.Income,
                text: creditIncomeText,
                CCExpenseTransactionId: transactionData.id,
                isRecurring: false,
                recurringEndDate: null,
                amountDefaultCurrency: amountDefaultCurrencyValue,
              },
            });
          }
        }

        return transactionData;
      },
      { isolationLevel: 'Serializable' },
    );

    revalidatePath('/');

    if (hiddenUntil) return { hidden: true };

    return {
      data:
        shouldEncrypt && encryptKey
          ? {
              ...transactionData,
              text: decrypt(transactionData.text, encryptKey),
              amount: decryptFloat(transactionData.amount, encryptKey),
              amountDefaultCurrency: decryptFloat(
                transactionData.amountDefaultCurrency,
                encryptKey,
              ),
            }
          : transactionData,
    };
  } catch (error: any) {
    console.log('error', error);

    return {
      error:
        error instanceof Error &&
        (error.message.startsWith('surprise.') ||
          error.message.startsWith('tags.') ||
          error.message.startsWith('customCategories.') ||
          error.message.startsWith('recurrence.'))
          ? error.message
          : 'Unable to save transaction',
    };
  }
}
