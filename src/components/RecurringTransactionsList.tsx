'use client';
import useDeleteConfirmation from '@/components/shared/useDeleteConfirmation';
import { useEffect, useState, useCallback } from 'react';
import { toast } from '@/lib/toast';
import {
  Box,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  List,
  Typography,
  Alert,
} from '@mui/material';
import { red } from '@mui/material/colors';
import { FormattedMessage, useIntl } from 'react-intl';
import { Transaction } from '@/lib/tags';

import getRecurringTransactions from '@/app/actions/getRecurringTransactions';
import getMonthlyForecast from '@/app/actions/getMonthlyForecast';
import TransactionItem from '@/components/TransactionItem';
import { formatCurrency } from '@/lib/formatCurrency';
import { useTransactions } from '@/context/TranasctionsContext';
import deleteTransaction from '@/app/actions/deleteTransaction';
import HistoryHeaderActions from './history/HistoryHeaderActions';
import { pageHeaderStyles, pageStyles } from './history/tokens';
import { useCategoryI18n } from '@/lib/useCategoryI18n';

interface CategoryForecast {
  category: string;
  averageAmount: number;
}

const RecurringTransactionsList = () => {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalExpense, setTotalExpense] = useState<number>(0);
  const [forecast, setForecast] = useState<{
    total?: number;
    categoryForecasts: CategoryForecast[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const showForecast =
    forecast &&
    (Boolean(forecast.total) || forecast.categoryForecasts.length > 0);
  const { locale } = useIntl();
  const { getLabel } = useCategoryI18n();
  const {
    setTransactionId,
    setIsTransactionModalOpen,
    transactionsRefreshKey,
    requestTransactionsRefresh,
    setTransactions: setContextTransactions,
  } = useTransactions();

  useEffect(() => {
    let active = true;

    const fetchData = async () => {
      setIsLoading(true);
      setError('');

      const [transactionsResult, forecastResult] = await Promise.all([
        getRecurringTransactions(),
        getMonthlyForecast(),
      ]);

      if (!active) return;

      if (transactionsResult.error) {
        setError(transactionsResult.error);
      } else {
        const fetchedTransactions = transactionsResult.transactions || [];
        setTransactions(fetchedTransactions);
        // Update context so AddTransactionModal can find the transaction for editing
        setContextTransactions(fetchedTransactions);
        setTotalExpense(transactionsResult.totalExpense || 0);
      }

      if (forecastResult.error) {
        setForecast(null);
      } else {
        setForecast({
          total: forecastResult.total,
          categoryForecasts: forecastResult.categoryForecasts,
        });
      }
    };

    fetchData()
      .catch(() => {
        if (active) setError('Database error');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [setContextTransactions, transactionsRefreshKey]);

  const handleEdit = useCallback(
    (transactionId: string) => {
      setTransactionId(transactionId);
      setIsTransactionModalOpen(true);
    },
    [setTransactionId, setIsTransactionModalOpen],
  );

  const { requestDelete, dialog } = useDeleteConfirmation(
    transactions,
    async ({ id }) => {
      const { message, error } = await deleteTransaction(id);

      if (error) {
        toast.error(error);

        return;
      }

      toast.success(message);
      requestTransactionsRefresh();
    },
  );

  if (isLoading) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        minHeight="400px"
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Alert severity="error">
        <FormattedMessage
          id="recurring.error"
          defaultMessage="Error loading recurring transactions: {error}"
          values={{ error }}
        />
      </Alert>
    );
  }

  const currentMonthFormatted = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <Box>
      {dialog}
      <Box sx={{ mb: 3 }}>
        <Typography variant="body1" color="text.secondary" gutterBottom>
          <FormattedMessage
            id="recurring.description"
            defaultMessage="Expected transactions for {month}"
            values={{ month: currentMonthFormatted }}
          />
        </Typography>
      </Box>

      {/* Forecast based on history */}
      {showForecast && (
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              <FormattedMessage
                id="recurring.forecast.historyTitle"
                defaultMessage="Forecast Based on History"
              />
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              <FormattedMessage
                id="recurring.forecast.historyDescription"
                defaultMessage="Average monthly spending over the last year"
              />
            </Typography>

            {/* Category forecasts */}
            <Box sx={{ mb: 2 }}>
              {forecast.categoryForecasts.map((item) => (
                <Box
                  key={item.category}
                  display="flex"
                  justifyContent="space-between"
                  alignItems="center"
                  sx={{ py: 0.5 }}
                >
                  <Typography variant="body2">
                    {getLabel(item.category as any)}
                  </Typography>
                  <Typography
                    variant="body2"
                    noWrap
                    sx={{ flexShrink: 0 }}
                    fontWeight="medium"
                  >
                    {formatCurrency(item.averageAmount)}
                  </Typography>
                </Box>
              ))}
            </Box>

            {/* Total forecast from categories */}
            <Divider sx={{ my: 1 }} />
            <Box
              display="flex"
              justifyContent="space-between"
              alignItems="center"
            >
              <Typography variant="h6">
                <FormattedMessage
                  id="recurring.forecast.categoriesTotal"
                  defaultMessage="Total Forecast"
                />
              </Typography>
              <Typography
                variant="h5"
                sx={{
                  color: red[500],
                  fontWeight: 'bold',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatCurrency(
                  forecast.total ??
                    forecast.categoryForecasts.reduce(
                      (sum, item) => sum + item.averageAmount,
                      0,
                    ),
                )}
              </Typography>
            </Box>
          </CardContent>
        </Card>
      )}

      {transactions.length === 0 ? (
        <Card>
          <CardContent>
            <Typography variant="body1" color="text.secondary" align="center">
              <FormattedMessage
                id="recurring.noTransactions"
                defaultMessage="No recurring transactions found for the current period"
              />
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                <FormattedMessage
                  id="recurring.transactions"
                  defaultMessage="Transactions ({count})"
                  values={{ count: transactions.length }}
                />
              </Typography>
              <List>
                {transactions.map((transaction) => (
                  <TransactionItem
                    key={transaction.id}
                    transaction={transaction}
                    handleEdit={handleEdit}
                    handleDelete={requestDelete}
                  />
                ))}
              </List>

              <Box
                sx={{ mt: 3 }}
                display="flex"
                justifyContent="space-between"
                alignItems="center"
              >
                <Typography variant="h6">
                  <FormattedMessage
                    id="recurring.totalExpense"
                    defaultMessage="Total Recurring expensess"
                  />
                </Typography>
                <Typography
                  variant="h5"
                  sx={{
                    color: red[500],
                    fontWeight: 'bold',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatCurrency(totalExpense)}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </>
      )}
    </Box>
  );
};

export default function RecurringTransactionsPage() {
  return (
    <Box component="section" sx={pageStyles}>
      <Box sx={pageHeaderStyles}>
        <Typography
          variant="h4"
          component="h1"
          sx={{
            minWidth: 0,
            fontSize: { xs: 20, sm: 34 },
            fontWeight: 600,
            lineHeight: 1.2,
          }}
        >
          <FormattedMessage id="recurring.title" />
        </Typography>
        <HistoryHeaderActions />
      </Box>
      <RecurringTransactionsList />
    </Box>
  );
}
