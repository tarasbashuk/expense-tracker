'use client';
import type { Transaction } from '@/lib/tags';
import { revealAt, validRevealDate } from '@/lib/surprises';
import { useRef, useState } from 'react';
import Decimal from 'decimal.js';
import { getLastPaymentDate, type RecurrenceEndMode } from '@/lib/recurrence';
import { toast } from '@/lib/toast';
import { SelectChangeEvent } from '@mui/material';
import { endOfDay, isSameMonth, isSameYear } from 'date-fns';
import { useIntl } from 'react-intl';

import { addUpdateTransaction } from '@/app/actions/addUpdateTransaction';
import { Currency, TransactionType } from '@prisma/client';
import {
  ExpenseCategory,
  IncomeCategory,
  TransactionCategory,
  TransactionFormData,
} from '@/constants/types';
import { useSettings } from '@/context/SettingsContexts';
import { useTransactions } from '@/context/TranasctionsContext';
import AddTransactionModalView from './AddTransactionModalView';
import { useCurrencies } from '@/context/CurrenciesContext';
import { CURRENCY_ISO_MAP } from '@/constants/constants';

type PrivateEdit = {
  transaction: Transaction;
  token: string;
  onClose: (_saved: boolean) => void;
};

const AddTransactionModal = ({
  privateEdit,
}: {
  privateEdit?: PrivateEdit;
}) => {
  const {
    settings: { defaultCurrency, creditCardTrackingEnabled },
  } = useSettings();
  const { currencies } = useCurrencies();
  const { formatMessage } = useIntl();

  const {
    transactions,
    transactionId,
    transactionDraft,
    isCopyTransactionFlow: copying,
    setTransactions,
    setTransactionId,
    setTransactionDraft,
    setIsCopyTransactionFlow,
    requestTransactionsRefresh,
    setIsTransactionModalOpen,
  } = useTransactions();

  const isCopyTransactionFlow = !privateEdit && copying;

  const calculateAmountInDefaultCurrency = (
    value: number,
    currency: Currency,
  ) => {
    const rateKey = `${CURRENCY_ISO_MAP[currency]}-${CURRENCY_ISO_MAP[defaultCurrency as Currency]}`;
    const rate = currencies[rateKey];

    if (rate) {
      let amountInDefaultCurrency: number;

      if (currency === Currency.UAH || defaultCurrency === Currency.UAH) {
        // Divide when converting to/from UAH
        amountInDefaultCurrency = new Decimal(value)
          .div(rate)
          .toDecimalPlaces(2)
          .toNumber();
      } else {
        // Multiply for other cross-currency conversions
        amountInDefaultCurrency = new Decimal(value)
          .mul(rate)
          .toDecimalPlaces(2)
          .toNumber();
      }

      return amountInDefaultCurrency;
    }
  };

  let initialAmount;
  let initialText = '';
  let initialCategory = '';
  let initialDate = new Date();
  let initialAmountDefaultCurrency;
  let initialCurrency = defaultCurrency;
  let initialIsCreditTransaction = false;
  let initialIsRecurring = false;
  let initialRecurringEndDate: Date | undefined;
  let initialType: TransactionType = TransactionType.Expense;

  if (!privateEdit && transactionDraft) {
    initialText = transactionDraft.text;
    initialAmount = transactionDraft.amount;
    initialCategory = transactionDraft.category;
    initialCurrency = transactionDraft.currency;
    initialType = transactionDraft.type;
    initialAmountDefaultCurrency = transactionDraft.amount
      ? calculateAmountInDefaultCurrency(
          transactionDraft.amount,
          transactionDraft.currency,
        )
      : undefined;
  }

  const selectedTransaction =
    privateEdit?.transaction ??
    transactions.find((tr) => tr.id === transactionId);

  const isEditMode = Boolean(selectedTransaction) && !isCopyTransactionFlow;

  if (selectedTransaction) {
    const {
      date,
      text,
      type,
      amount,
      category,
      currency,
      isCreditTransaction,
      isRecurring,
      recurringEndDate,
      amountDefaultCurrency,
    } = selectedTransaction;

    initialText = text;
    initialType = type;
    initialAmount = amount;
    initialCurrency = currency;
    const isLegacyCreditCategory =
      category === IncomeCategory.CreditReceived ||
      category === ExpenseCategory.CCRepayment;
    initialCategory =
      isCopyTransactionFlow &&
      !creditCardTrackingEnabled &&
      isLegacyCreditCategory
        ? ''
        : category;
    initialDate = isCopyTransactionFlow ? new Date() : new Date(date);
    initialIsCreditTransaction =
      !isCopyTransactionFlow || creditCardTrackingEnabled
        ? !!isCreditTransaction
        : false;
    initialIsRecurring = !!isRecurring;
    initialRecurringEndDate = isCopyTransactionFlow
      ? undefined
      : recurringEndDate
        ? new Date(recurringEndDate)
        : undefined;
    initialAmountDefaultCurrency = isCopyTransactionFlow
      ? calculateAmountInDefaultCurrency(amount, currency)
      : amountDefaultCurrency;
  }

  const [tagIds, setTagIds] = useState<string[]>(
    selectedTransaction?.tags?.map(({ id }) => id) ||
      transactionDraft?.tagIds ||
      [],
  );

  const [text, setText] = useState<string | undefined>(initialText);
  const [amount, setAmount] = useState<number | undefined>(initialAmount);
  const [amountDefaultCurrency, setAmountDefaultCurrency] = useState<
    number | undefined
  >(initialAmountDefaultCurrency);

  const [date, setDate] = useState<Date>(initialDate);
  const [category, setCategory] = useState<TransactionCategory | string>(
    initialCategory,
  );
  const [transactionType, setTranasctionType] =
    useState<TransactionType>(initialType);
  const [currency, setCurrency] = useState<Currency>(initialCurrency);
  const [isCreditTransaction, setIsCreditTransaction] = useState(
    initialIsCreditTransaction,
  );
  // Undefined means off, null means waiting for a date.
  const originalReveal = privateEdit?.transaction.hiddenUntil ?? undefined;
  const [revealDate, setRevealDate] = useState<Date | null | undefined>(
    originalReveal,
  );
  const surpriseInvalid =
    revealDate !== undefined &&
    revealDate !== originalReveal &&
    !validRevealDate(revealDate);

  const [isRecurring, setIsRecurring] = useState(initialIsRecurring);
  const [customEndDate, setRecurringEndDate] = useState<Date | undefined>(
    initialRecurringEndDate,
  );

  const [recurrenceEndMode, setRecurrenceEndMode] = useState<RecurrenceEndMode>(
    selectedTransaction?.recurrenceEndMode ??
      (initialRecurringEndDate ? 'date' : 'never'),
  );
  const [paymentCount, setPaymentCount] = useState(
    String(selectedTransaction?.recurringPaymentCount ?? 10),
  );
  const [isLastDayOfMonth, setIsLastDayOfMonth] = useState(
    selectedTransaction?.isLastDayOfMonth ?? false,
  );
  const dayOfMonth =
    !isCopyTransactionFlow && selectedTransaction?.dayOfMonth
      ? selectedTransaction.dayOfMonth
      : date.getDate();
  const paymentNumber = isCopyTransactionFlow
    ? 1
    : (selectedTransaction?.recurringPaymentNumber ?? 1);
  const recurringEndDate =
    !isRecurring || recurrenceEndMode === 'never'
      ? undefined
      : recurrenceEndMode === 'count'
        ? getLastPaymentDate(date, Number(paymentCount) - paymentNumber + 1, {
            isLastDayOfMonth,
            dayOfMonth,
          })
        : customEndDate;
  const recurrenceInvalid =
    isRecurring &&
    recurrenceEndMode !== 'never' &&
    (!recurringEndDate ||
      !Number.isFinite(recurringEndDate.getTime()) ||
      recurringEndDate < date);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const saving = useRef(false);

  const isBaseAmountShown = currency !== defaultCurrency;

  const handleClose = () => {
    if (privateEdit) {
      privateEdit.onClose(false);

      return;
    }

    setTransactionId(null);
    setTransactionDraft(null);
    setIsCopyTransactionFlow(false);
    setIsTransactionModalOpen(false);
  };

  const handleTypeChange = (newType: TransactionType) => {
    setTranasctionType(newType);
    setCategory('');
  };

  const handleDateChange = (value: Date | null) => {
    const newValue = value ? value : new Date();
    // TODO: check all cases, MB need to convert to string
    setDate(newValue);
  };

  const handleTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setText(value);
  };

  const handleAmountChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // to prevent passing 0 value if the event.target.value is an empty string
    const value = Number(event.target.value) || undefined;
    setAmount(value);

    if (isBaseAmountShown && value) {
      const amountInDefaultCurrency = calculateAmountInDefaultCurrency(
        value,
        currency,
      );

      setAmountDefaultCurrency(amountInDefaultCurrency);
    }
  };

  const handleAmountDefaultCurrencyChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const value = Number(event.target.value) || undefined;
    setAmountDefaultCurrency(value);
  };

  const handleCurrencyChange = (event: SelectChangeEvent) => {
    const newCurrency = event.target.value as Currency;
    setCurrency(newCurrency);

    if (amount) {
      const amountInDefaultCurrency = calculateAmountInDefaultCurrency(
        amount,
        newCurrency,
      );

      setAmountDefaultCurrency(amountInDefaultCurrency);
    }
  };

  const handleCategoryChange = (event: SelectChangeEvent) => {
    setCategory(event.target.value as TransactionCategory);
  };

  const handleIsCreditChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setIsCreditTransaction(event.target.checked);
  };

  const handleIsRecurringChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setIsRecurring(event.target.checked);

    if (!event.target.checked) {
      setRecurrenceEndMode('never');
      setRecurringEndDate(undefined);
    }
  };

  const handleRecurringEndDateChange = (value: Date | null) => {
    setRecurringEndDate(value ? endOfDay(value) : undefined);
  };

  // This is a rework of legacy implementaions from Brad Traversy cource,
  // TODO: think about using react-hook-form
  const clientAction = async () => {
    if (saving.current || surpriseInvalid || recurrenceInvalid) return;

    saving.current = true;
    setIsSaving(true);
    setSaveError('');

    try {
      const formData: TransactionFormData = {
        ...(privateEdit && { accessToken: privateEdit.token }),
        hiddenUntil:
          revealDate && revealDate !== originalReveal
            ? revealAt(revealDate)
            : originalReveal,
        tagIds,
        date,
        currency,
        category,
        isCreditTransaction,
        isRecurring,
        recurringEndDate,
        recurrenceEndMode,
        isLastDayOfMonth,
        recurringPaymentCount:
          recurrenceEndMode === 'count' ? Number(paymentCount) : undefined,
        text: text as string,
        type: transactionType,
        amount: amount as number,
        amountDefaultCurrency: amountDefaultCurrency as number,
      };
      const transactionId = !isCopyTransactionFlow
        ? selectedTransaction?.id
        : undefined;

      const { data, hidden, error } = await addUpdateTransaction(
        formData,
        isBaseAmountShown,
        transactionId,
      );

      if (error) {
        setSaveError(
          error.startsWith('surprise.') ||
            error.startsWith('tags.') ||
            error.startsWith('customCategories.') ||
            error.startsWith('recurrence.')
            ? formatMessage({ id: error })
            : error,
        );
      } else if (data || hidden) {
        toast.success(
          formatMessage({
            id: isEditMode ? 'addTransaction.saved' : 'addTransaction.added',
            defaultMessage: isEditMode
              ? 'Changes were saved'
              : 'A transaction was added',
          }),
        );

        if (privateEdit) {
          requestTransactionsRefresh();
          privateEdit.onClose(true);

          return;
        }

        if (!data) {
          setTransactions((rows) =>
            rows.filter((row) => row.id !== transactionId),
          );
          requestTransactionsRefresh();
          handleClose();

          return;
        }

        const isTrFromTheCurrentMonth = isSameMonth(
          data.date,
          transactions[0]?.date,
        );
        const isTrFromTheCurrentYear = isSameYear(
          data.date,
          transactions[0]?.date,
        );

        // No need to update transactions if a new transaction belongs to a different than the current year/month
        if (isTrFromTheCurrentMonth && isTrFromTheCurrentYear) {
          setTransactions((transactions) => {
            const existingIndex = transactions.findIndex(
              (tr) => tr.id === data.id,
            );

            let updatedTransactions;

            if (existingIndex !== -1) {
              // Update the existing transaction
              updatedTransactions = [
                ...transactions.slice(0, existingIndex),
                data,
                ...transactions.slice(existingIndex + 1),
              ];
            } else {
              // Add new transaction
              updatedTransactions = [data, ...transactions];
            }

            // Sort transactions by date in descending order
            updatedTransactions.sort(
              (trA, trB) =>
                new Date(trB.date).getTime() - new Date(trA.date).getTime(),
            );

            return updatedTransactions;
          });
        }
        requestTransactionsRefresh();
        handleClose();
      }
    } catch {
      setSaveError(formatMessage({ id: 'common.saveFailed' }));
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  return (
    <AddTransactionModalView
      tagIds={tagIds}
      onTagsChange={setTagIds}
      text={text}
      date={date}
      amount={amount}
      category={category}
      currency={currency}
      isSubmitDisabled={isSaving || recurrenceInvalid || surpriseInvalid}
      privateEdit={Boolean(privateEdit)}
      revealDate={revealDate}
      onRevealChange={
        isEditMode &&
        (selectedTransaction?.isRecurring ||
          selectedTransaction?.CCExpenseTransactionId)
          ? undefined
          : setRevealDate
      }
      isSaving={isSaving}
      saveError={saveError}
      transactionType={transactionType}
      isEditMode={isEditMode}
      isCopyMode={isCopyTransactionFlow}
      isBaseAmountShown={isBaseAmountShown}
      isCreditTransaction={isCreditTransaction}
      creditCardTrackingEnabled={creditCardTrackingEnabled}
      isRecurring={isRecurring}
      recurringEndDate={recurringEndDate}
      isLastDayOfMonth={isLastDayOfMonth}
      onLastDayOfMonthChange={setIsLastDayOfMonth}
      dayOfMonth={dayOfMonth}
      recurrenceEndMode={recurrenceEndMode}
      onRecurrenceEndModeChange={setRecurrenceEndMode}
      paymentCount={paymentCount}
      paymentNumber={paymentNumber}
      isSeries={
        Boolean(selectedTransaction?.recurringSeriesId) &&
        !isCopyTransactionFlow
      }
      onPaymentCountChange={setPaymentCount}
      amountDefaultCurrency={amountDefaultCurrency}
      onSubmit={clientAction}
      handleClose={handleClose}
      handleTypeChange={handleTypeChange}
      handleDateChange={handleDateChange}
      handleTextChange={handleTextChange}
      handleAmountChange={handleAmountChange}
      handleCurrencyChange={handleCurrencyChange}
      handleCategoryChange={handleCategoryChange}
      handleIsCreditChange={handleIsCreditChange}
      handleIsRecurringChange={handleIsRecurringChange}
      handleRecurringEndDateChange={handleRecurringEndDateChange}
      handleAmountDefaultCurrencyChange={handleAmountDefaultCurrencyChange}
    />
  );
};

export default AddTransactionModal;
