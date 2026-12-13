'use client';
import SurpriseMarker from '@/components/SurpriseMarker';
import RecurringPaymentLabel from '@/components/RecurringPaymentLabel';
import { RepeatIcon } from '@/components/shared/icons';
import TagBadges from './tags/TagBadges';
import { cardRadius } from './history/tokens';
import { FC, useMemo } from 'react';
import { Box, Typography, Tooltip } from '@mui/material';
import {
  DataGrid,
  GridColDef,
  gridDateComparator,
  GridFooter,
  gridPaginatedVisibleSortedGridRowEntriesSelector,
  useGridApiContext,
} from '@mui/x-data-grid';
import { TransactionType } from '@prisma/client';
import { Transaction } from '@/lib/tags';
import { useIntl } from 'react-intl';

import { CURRENCY_SYMBOL_MAP } from '@/constants/constants';
import { TransactionCategory } from '@/constants/types';
import { getTransactionSign, formatDate } from '@/lib/utils';
import { useSettings } from '@/context/SettingsContexts';
import { Locale } from '@/locales';
import MobileWarning from './shared/MobileWarning';
import TransactionActionsMenu from './TransactionActionsMenu';
import { useCategoryI18n } from '@/lib/useCategoryI18n';

interface TransactionsDataGridProps {
  rows: Transaction[];
  isLoading?: boolean;
  /* eslint-disable no-unused-vars*/
  handleCopy: (id: string) => void;
  handleEdit: (id: string) => void;
  handleDelete: (id: string) => void;
  /* eslint-enable */
}

const CurrentSum = () => {
  let income = 0;
  let expense = 0;
  const apiRef = useGridApiContext();
  const { settings } = useSettings();
  const { formatMessage } = useIntl();
  const currentRows = gridPaginatedVisibleSortedGridRowEntriesSelector(apiRef);
  const currencySymbol = CURRENCY_SYMBOL_MAP[settings?.defaultCurrency];

  currentRows.forEach(({ model }) => {
    if (model.type === TransactionType.Income) {
      income += model.amountDefaultCurrency;
    } else {
      expense += model.amountDefaultCurrency;
    }
  });

  return (
    <Box
      sx={{
        position: 'absolute',
        top: '0.25rem',
        left: '0.5rem',
      }}
    >
      <Typography variant="body1" sx={{ fontWeight: 600 }}>
        {formatMessage({
          id: 'incomeExpense.income',
          defaultMessage: 'Income',
        })}
        : {income.toFixed(2)} {currencySymbol}
      </Typography>
      <Typography variant="body1" sx={{ fontWeight: 600 }}>
        {formatMessage({
          id: 'incomeExpense.expense',
          defaultMessage: 'Expense',
        })}
        : {expense.toFixed(2)} {currencySymbol}
      </Typography>
    </Box>
  );
};

const DefaultCurrencyHeader = () => {
  const { settings } = useSettings();
  const { formatMessage } = useIntl();

  return formatMessage(
    { id: 'grid.amountDefaultCurrency', defaultMessage: 'Amount, {currency}' },
    { currency: CURRENCY_SYMBOL_MAP[settings?.defaultCurrency] },
  );
};

const TransactionsDataGrid: FC<TransactionsDataGridProps> = ({
  rows,
  isLoading = false,
  handleCopy,
  handleEdit,
  handleDelete,
}) => {
  const { formatMessage, locale } = useIntl();
  const { getLabel } = useCategoryI18n();
  const columns: GridColDef<Transaction>[] = useMemo(
    () => [
      {
        field: 'date',
        headerName: formatMessage({ id: 'grid.date', defaultMessage: 'Date' }),
        width: 130,
        sortComparator: (_v1, _v2, cellParams1, cellParams2) => {
          const row1 = cellParams1.api.getRow(cellParams1.id);
          const row2 = cellParams2.api.getRow(cellParams2.id);
          const val1 = row1.date;
          const val2 = row2.date;

          return gridDateComparator(val1, val2, cellParams1, cellParams2);
        },
        valueGetter: (date: string) => formatDate(date, locale as Locale),
      },
      {
        field: 'category',
        headerName: formatMessage({
          id: 'grid.category',
          defaultMessage: 'Category',
        }),
        width: 200,
        valueGetter: (category: TransactionCategory) => getLabel(category),
        // editable: true,
      },
      {
        field: 'text',
        renderCell: ({ row }) => (
          <Box sx={{ py: 1, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
            {row.text}
            {row.hiddenUntil && (
              <>
                {' '}
                <SurpriseMarker />
              </>
            )}
            <TagBadges tags={row.tags} />
          </Box>
        ),
        headerName: formatMessage({
          id: 'grid.description',
          defaultMessage: 'Description',
        }),
        width: 260,
        // editable: true,
      },
      {
        field: 'isRecurring',
        headerName: formatMessage({
          id: 'grid.recurring',
          defaultMessage: 'Recurring',
        }),
        width: 140,
        align: 'center',
        headerAlign: 'center',
        sortable: false,
        renderCell: ({ row }) => {
          if (!row.isRecurring)
            return <RecurringPaymentLabel transaction={row} />;

          const recurringEndDateFormatted = row.recurringEndDate
            ? formatDate(new Date(row.recurringEndDate), locale as Locale)
            : null;
          const tooltip =
            formatMessage({
              id: 'grid.recurringTooltip',
              defaultMessage: 'Recurring transaction',
            }) +
            (recurringEndDateFormatted
              ? ` ${formatMessage({ id: 'grid.until', defaultMessage: 'until' })} ${recurringEndDateFormatted}`
              : ` (${formatMessage({ id: 'grid.infinite', defaultMessage: 'infinite' })})`);

          return (
            <Box sx={{ textAlign: 'center', lineHeight: 1 }}>
              <Tooltip title={tooltip} arrow>
                <RepeatIcon
                  sx={{
                    color: 'success.main',
                    fontSize: '1.2rem',
                    cursor: 'help',
                  }}
                />
              </Tooltip>
              <RecurringPaymentLabel transaction={row} />
            </Box>
          );
        },
      },
      {
        field: 'amount',
        headerName: formatMessage({
          id: 'grid.amount',
          defaultMessage: 'Amount',
        }),
        type: 'number',
        width: 100,
        align: 'left',
        sortable: false,
        headerAlign: 'left',
        valueGetter: (amount, row) => {
          const sign = getTransactionSign(row.type);

          return `${sign} ${Math.abs(amount)} ${CURRENCY_SYMBOL_MAP[row.currency]}`;
        },
        // editable: true,
      },
      {
        field: 'amountDefaultCurrency',
        renderHeader: () => <DefaultCurrencyHeader />,
        width: 100,
        sortComparator: (_v1, _v2, cellParams1, cellParams2) => {
          const row1 = cellParams1.api.getRow(cellParams1.id);
          const row2 = cellParams2.api.getRow(cellParams2.id);
          const val1 = row1.amountDefaultCurrency;
          const val2 = row2.amountDefaultCurrency;

          return val2 - val1;
        },
        valueGetter: (amount, row) => {
          const sign = getTransactionSign(row.type);

          return `${sign} ${Math.abs(amount!)}`;
        },
      },
      {
        field: 'type',
        headerName: formatMessage({ id: 'grid.type', defaultMessage: 'Type' }),
        width: 80,
        valueGetter: (type) => {
          return formatMessage({
            id: type === 'Income' ? 'grid.income' : 'grid.expense',
            defaultMessage: type === 'Income' ? 'Income' : 'Expense',
          });
        },
      },
      {
        field: 'Action menu',
        sortable: false,
        filterable: false,
        renderHeader: () => null,
        width: 56,
        align: 'center',
        renderCell: ({ row }) => {
          return (
            <TransactionActionsMenu
              transaction={row}
              onEdit={() => handleEdit(row.id)}
              onCopy={() => handleCopy(row.id)}
              onDelete={() => handleDelete(row.id)}
            />
          );
        },
      },
    ],
    [formatMessage, getLabel, handleEdit, handleCopy, handleDelete, locale],
  );

  return (
    <>
      <MobileWarning />
      <Box
        sx={{
          height: 570,
          width: '100%',
          backgroundColor: 'background.paper',
          marginTop: 2,
          borderRadius: cardRadius,
          overflow: 'hidden',
        }}
      >
        <DataGrid
          sx={{
            borderRadius: cardRadius,
            overflow: 'hidden',
            '& .MuiDataGrid-main': {
              borderTopLeftRadius: 'inherit',
              borderTopRightRadius: 'inherit',
              overflow: 'hidden',
            },
            '& .MuiDataGrid-columnHeaders': {
              borderTopLeftRadius: 'inherit',
              borderTopRightRadius: 'inherit',
              overflow: 'hidden',
            },
          }}
          rows={rows}
          getRowHeight={() => 'auto'}
          columns={columns}
          loading={isLoading}
          initialState={{
            pagination: {
              paginationModel: {
                pageSize: 10,
              },
            },
          }}
          pageSizeOptions={[10, 20, 50, 100]}
          disableRowSelectionOnClick
          slots={{
            footer: () => (
              <Box
                position="relative"
                sx={{
                  borderBottomLeftRadius: cardRadius,
                  borderBottomRightRadius: cardRadius,
                  overflow: 'hidden',
                  bgcolor: 'background.paper',
                }}
              >
                <CurrentSum />
                <GridFooter />
              </Box>
            ),
          }}
        />
      </Box>
    </>
  );
};

export default TransactionsDataGrid;
