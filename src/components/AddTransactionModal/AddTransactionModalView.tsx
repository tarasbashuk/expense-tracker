'use client';
import { holidayOptions } from '@/lib/surprises';
import { useCategoryCatalog } from '../categories/useCategoryCatalog';
import { categoryOptions, isCustomCategory } from '@/lib/customCategories';
import {
  CreditCardIcon,
  GiftIcon,
  RepeatIcon,
} from '@/components/shared/icons';
import ResponsiveDialog, { FormTitle } from '../shared/ResponsiveDialog';
import { getNextPaymentDate, type RecurrenceEndMode } from '@/lib/recurrence';
import { addDays, startOfDay } from 'date-fns';
import TagsAndRecurrence from './TagsAndRecurrence';
import TagPicker from '../tags/TagPicker';
import {
  Alert,
  CircularProgress,
  Button,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  OutlinedInput,
  InputAdornment,
  TextField,
  DialogContent,
  Divider,
  DialogActions,
  Box,
  Grid,
  SelectChangeEvent,
  FormControlLabel,
  FormHelperText,
  Checkbox,
  Switch,
} from '@mui/material';

import { CURRENCY_SYMBOL_MAP, DATE_FORMATS } from '@/constants/constants';
import { Currency, TransactionType } from '@prisma/client';
import { TransactionCategory } from '@/constants/types';
import CategoryIcon from '../history/CategoryIcon';
import { DatePicker } from '@mui/x-date-pickers';
import CurrencySelect from '../CurrencySelect';
import TransactionTypeButtonGroup from '../shared/TransactionTypeButtonGroup';
import { FormattedMessage, useIntl } from 'react-intl';
import { useCategoryI18n } from '@/lib/useCategoryI18n';

interface Props {
  tagIds?: string[];
  onTagsChange?: (_ids: string[]) => void;
  date: Date;
  text?: string;
  amount?: number;
  category: string;
  currency: Currency;
  isEditMode: boolean;
  isCopyMode?: boolean;
  privateEdit?: boolean;
  revealDate?: Date | null;
  onRevealChange?: (_date: Date | null | undefined) => void;
  isSubmitDisabled: boolean;
  isSaving?: boolean;
  saveError?: string;
  isBaseAmountShown: boolean;
  isCreditTransaction: boolean;
  creditCardTrackingEnabled: boolean;
  isRecurring?: boolean;
  recurringEndDate?: Date;
  isLastDayOfMonth?: boolean;
  onLastDayOfMonthChange?: (_value: boolean) => void;
  dayOfMonth?: number;
  recurrenceEndMode?: RecurrenceEndMode;
  onRecurrenceEndModeChange?: (_value: RecurrenceEndMode) => void;
  paymentCount?: string;
  paymentNumber?: number;
  isSeries?: boolean;
  onPaymentCountChange?: (_value: string) => void;
  amountDefaultCurrency?: number;
  transactionType: TransactionType;
  handleClose: () => void;
  onSubmit: () => void;
  /* eslint-disable no-unused-vars*/
  handleTypeChange: (newType: TransactionType) => void;
  handleDateChange: (date: Date | null) => void;
  handleAmountChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  handleCurrencyChange: (event: SelectChangeEvent) => void;
  handleTextChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  handleCategoryChange: (event: SelectChangeEvent) => void;
  handleIsCreditChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  handleIsRecurringChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  handleRecurringEndDateChange: (date: Date | null) => void;
  handleAmountDefaultCurrencyChange: (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => void;
  /* eslint-enable */
}

const AddTransactionModalView: React.FC<Props> = ({
  tagIds = [],
  onTagsChange,
  date,
  text,
  amount,
  category,
  currency,
  isEditMode,
  isCopyMode = false,
  transactionType,
  privateEdit,
  revealDate,
  onRevealChange,
  isSubmitDisabled,
  isSaving = false,
  saveError,
  isBaseAmountShown,
  isCreditTransaction,
  creditCardTrackingEnabled,
  isRecurring,
  recurringEndDate,
  isLastDayOfMonth = false,
  onLastDayOfMonthChange,
  dayOfMonth,
  recurrenceEndMode = 'never',
  onRecurrenceEndModeChange,
  paymentCount = '10',
  paymentNumber = 1,
  isSeries = false,
  onPaymentCountChange,
  amountDefaultCurrency,
  onSubmit,
  handleClose,
  handleTypeChange,
  handleDateChange,
  handleAmountChange,
  handleCurrencyChange,
  handleTextChange,
  handleCategoryChange,
  handleIsCreditChange,
  handleIsRecurringChange,
  handleRecurringEndDateChange,
  handleAmountDefaultCurrencyChange,
}) => {
  const {
    categories: customCategories,
    error: categoryError,
    loading: categoriesLoading,
  } = useCategoryCatalog();
  const scheduledDay = dayOfMonth ?? date.getDate();
  const nextPaymentDate = getNextPaymentDate(date, {
    isLastDayOfMonth,
    dayOfMonth: scheduledDay,
  });
  const validSchedule =
    Number.isFinite(nextPaymentDate.getTime()) &&
    (recurrenceEndMode === 'never' ||
      Boolean(
        recurringEndDate && Number.isFinite(recurringEndDate.getTime()),
      )) &&
    (recurrenceEndMode !== 'count' ||
      (Number.isInteger(Number(paymentCount)) &&
        Number(paymentCount) >= paymentNumber));
  const scheduleFinished =
    (recurrenceEndMode === 'count' && Number(paymentCount) === paymentNumber) ||
    (recurrenceEndMode !== 'never' &&
      recurringEndDate &&
      startOfDay(nextPaymentDate) > startOfDay(recurringEndDate));

  const activeCategories = categoryOptions(
    customCategories,
    transactionType,
    creditCardTrackingEnabled,
  );
  const allCategories = categoryOptions(
    customCategories,
    transactionType,
    true,
    true,
  );
  const selectedLegacyCategory = allCategories.find(
    ({ value }) => value === category,
  );
  const categories =
    selectedLegacyCategory &&
    !activeCategories.some(({ value }) => value === category)
      ? [...activeCategories, selectedLegacyCategory]
      : activeCategories;

  const selectedCategoryUnavailable =
    isCustomCategory(category) &&
    !categoriesLoading &&
    !categoryError &&
    !(isEditMode ? allCategories : activeCategories).some(
      ({ value }) => value === category,
    );
  const categoryNotReady =
    isCustomCategory(category) &&
    (categoriesLoading ||
      Boolean(categoryError) ||
      selectedCategoryUnavailable);

  const { formatMessage } = useIntl();
  const { getLabel } = useCategoryI18n();

  return (
    <ResponsiveDialog
      open
      maxWidth="sm"
      onClose={(_, reason) => {
        if (reason !== 'backdropClick' && !isSaving) handleClose();
      }}
    >
      <FormTitle onClose={handleClose} disabled={isSaving}>
        {formatMessage({
          id: isCopyMode
            ? 'home.repeatTransaction'
            : isEditMode
              ? 'addTransaction.editTitle'
              : 'addTransaction.title',
        })}
      </FormTitle>
      <DialogContent>
        {categoryError && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {formatMessage({ id: categoryError })}
          </Alert>
        )}
        {selectedCategoryUnavailable && (
          <Alert severity="info" sx={{ mb: 2 }}>
            {formatMessage({ id: 'customCategories.chooseActive' })}
          </Alert>
        )}
        {saveError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {saveError}
          </Alert>
        )}
        <form
          id="transaction-form"
          onSubmit={(event) => {
            event.preventDefault();

            if (!isSubmitDisabled && !categoryNotReady) onSubmit();
          }}
        >
          <Grid container spacing={2} justifyContent="space-between">
            <Grid item xs={12} sm={8}>
              <TransactionTypeButtonGroup
                transactionType={transactionType}
                setTranasctionType={handleTypeChange}
                buttonsSx={{
                  paddingTop: '13.875px',
                  paddingBottom: '13.875px',
                }}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <DatePicker
                label={formatMessage({
                  id: 'addTransaction.date',
                  defaultMessage: 'Date',
                })}
                name="date"
                value={date}
                onChange={handleDateChange}
                format={DATE_FORMATS.YYYY_MM_DD}
                slotProps={{
                  textField: {
                    fullWidth: true,
                  },
                }}
              />
            </Grid>

            <Grid item xs={8}>
              <FormControl required fullWidth variant="outlined">
                <InputLabel htmlFor="amount">
                  <FormattedMessage
                    id="addTransaction.amount"
                    defaultMessage="Amount"
                  />
                </InputLabel>
                <OutlinedInput
                  label={formatMessage({ id: 'addTransaction.amount' })}
                  id="amount"
                  name="amount"
                  type="number"
                  inputProps={{ min: 0, step: '0.01' }}
                  value={amount ?? ''}
                  onChange={handleAmountChange}
                  startAdornment={
                    <InputAdornment position="start">
                      {CURRENCY_SYMBOL_MAP[currency]}
                    </InputAdornment>
                  }
                />
              </FormControl>
            </Grid>

            <Grid item xs={4}>
              <CurrencySelect
                value={currency}
                onChange={handleCurrencyChange}
              />
            </Grid>

            {isBaseAmountShown && (
              <>
                <Grid item xs={8}>
                  <FormControl required fullWidth variant="outlined">
                    <InputLabel htmlFor="amountDefaultCurrency">
                      <FormattedMessage
                        id="addTransaction.amountBase"
                        defaultMessage="Amount in base currency"
                      />
                    </InputLabel>
                    <OutlinedInput
                      id="amountDefaultCurrency"
                      label={formatMessage({ id: 'addTransaction.amountBase' })}
                      name="amountDefaultCurrency"
                      type="number"
                      inputProps={{ min: 0, step: '0.01' }}
                      value={amountDefaultCurrency ?? ''}
                      onChange={handleAmountDefaultCurrencyChange}
                      startAdornment={
                        <InputAdornment position="start">
                          {CURRENCY_SYMBOL_MAP.EUR}
                        </InputAdornment>
                      }
                    />
                  </FormControl>
                </Grid>

                <Grid item xs={4}>
                  <FormControl variant="outlined" fullWidth>
                    <InputLabel>
                      <FormattedMessage
                        id="addTransaction.baseCurrency"
                        defaultMessage="Base currency"
                      />
                    </InputLabel>
                    <Select
                      label={formatMessage({
                        id: 'addTransaction.baseCurrency',
                      })}
                      disabled
                      value={CURRENCY_SYMBOL_MAP.EUR}
                    >
                      <MenuItem value={CURRENCY_SYMBOL_MAP.EUR}>
                        {CURRENCY_SYMBOL_MAP.EUR}
                      </MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
              </>
            )}

            <Grid item xs={12}>
              <FormControl fullWidth variant="outlined">
                <InputLabel id="transaction-category-label">
                  <FormattedMessage
                    id="addTransaction.category"
                    defaultMessage="Category"
                  />
                </InputLabel>
                <Select
                  labelId="transaction-category-label"
                  label={formatMessage({ id: 'addTransaction.category' })}
                  name="category"
                  value={category as string}
                  onChange={handleCategoryChange}
                >
                  {categories.map(({ value }) => (
                    <MenuItem
                      key={value}
                      value={value}
                      disabled={
                        isCustomCategory(value) &&
                        !isEditMode &&
                        !activeCategories.some((item) => item.value === value)
                      }
                    >
                      <Stack
                        direction="row"
                        alignItems="center"
                        sx={{ gap: 1 }}
                      >
                        <CategoryIcon category={value} />
                        {getLabel(value as TransactionCategory)}
                      </Stack>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>

            <Grid item xs={12}>
              <TextField
                required
                fullWidth
                label={formatMessage({
                  id: 'addTransaction.text',
                  defaultMessage: 'Text',
                })}
                name="text"
                type="text"
                variant="outlined"
                value={text ?? ''}
                onChange={handleTextChange}
              />
            </Grid>

            {creditCardTrackingEnabled && (
              <Grid item xs={12}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={isCreditTransaction}
                      onChange={handleIsCreditChange}
                    />
                  }
                  label={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <CreditCardIcon
                        sx={{ fontSize: '1.2rem', color: 'primary.main' }}
                      />
                      <FormattedMessage
                        id="addTransaction.paidByCC"
                        defaultMessage="Paid by credit card"
                      />
                    </Box>
                  }
                />
              </Grid>
            )}
            <Grid item xs={12}>
              <TagsAndRecurrence
                isEditMode={isEditMode}
                tagCount={tagIds.length}
                recurring={Boolean(isRecurring)}
                initiallyExpanded={privateEdit}
              >
                <Grid container spacing={2}>
                  {onTagsChange && (
                    <Grid item xs={12}>
                      <TagPicker
                        value={tagIds}
                        onChange={onTagsChange}
                        disabled={isSaving}
                      />
                    </Grid>
                  )}

                  <Grid item xs={12}>
                    {onTagsChange && <Divider sx={{ mb: 1 }} />}
                    <FormControlLabel
                      labelPlacement="start"
                      sx={{
                        width: '100%',
                        mx: 0,
                        justifyContent: 'space-between',
                      }}
                      control={
                        <Switch
                          disabled={revealDate !== undefined}
                          checked={isRecurring || false}
                          onChange={handleIsRecurringChange}
                          inputProps={{ role: 'switch' }}
                        />
                      }
                      label={
                        <Stack
                          component="span"
                          direction="row"
                          alignItems="center"
                          spacing={1}
                        >
                          <RepeatIcon fontSize="small" />
                          <span>
                            <FormattedMessage
                              id="addTransaction.recurring"
                              defaultMessage="Recurring (monthly)"
                            />
                          </span>
                        </Stack>
                      }
                    />
                  </Grid>

                  {isSeries && (
                    <Grid item xs={12}>
                      <Alert severity="info">
                        {formatMessage({ id: 'recurrence.seriesHint' })}
                      </Alert>
                    </Grid>
                  )}

                  {isRecurring && (
                    <Grid item xs={12}>
                      <Stack spacing={2}>
                        <FormControl disabled={isSaving}>
                          <FormControlLabel
                            control={
                              <Switch
                                checked={isLastDayOfMonth}
                                onChange={(event) =>
                                  onLastDayOfMonthChange?.(event.target.checked)
                                }
                                inputProps={{ role: 'switch' }}
                              />
                            }
                            label={formatMessage({
                              id: 'recurrence.lastDayOfMonth',
                            })}
                          />
                          <FormHelperText>
                            {formatMessage(
                              {
                                id: isLastDayOfMonth
                                  ? 'recurrence.lastDayHint'
                                  : scheduledDay >= 29
                                    ? 'recurrence.dayOfMonthHint'
                                    : 'recurrence.dayOfMonthShortHint',
                              },
                              { day: scheduledDay },
                            )}
                          </FormHelperText>
                          {validSchedule && (
                            <FormHelperText>
                              {formatMessage(
                                {
                                  id: scheduleFinished
                                    ? 'recurrence.noNextPayment'
                                    : 'recurrence.nextPayment',
                                },
                                { date: nextPaymentDate },
                              )}
                            </FormHelperText>
                          )}
                        </FormControl>
                        <TextField
                          select
                          fullWidth
                          label={formatMessage({ id: 'recurrence.ending' })}
                          value={recurrenceEndMode}
                          onChange={(event) =>
                            onRecurrenceEndModeChange?.(
                              event.target.value as RecurrenceEndMode,
                            )
                          }
                        >
                          {(['never', 'count', 'date'] as const).map((mode) => (
                            <MenuItem key={mode} value={mode}>
                              {formatMessage({ id: `recurrence.${mode}` })}
                            </MenuItem>
                          ))}
                        </TextField>
                        {recurrenceEndMode === 'count' && (
                          <TextField
                            type="number"
                            label={formatMessage({ id: 'recurrence.payments' })}
                            value={paymentCount}
                            onChange={(event) =>
                              onPaymentCountChange?.(event.target.value)
                            }
                            inputProps={{
                              min: paymentNumber,
                              max: 1200,
                              step: 1,
                            }}
                            required
                            error={!recurringEndDate}
                            helperText={
                              recurringEndDate
                                ? formatMessage(
                                    { id: 'recurrence.seriesSummary' },
                                    {
                                      count: Number(paymentCount),
                                      number: paymentNumber,
                                      date: recurringEndDate,
                                    },
                                  )
                                : formatMessage({
                                    id: 'recurrence.invalidCount',
                                  })
                            }
                          />
                        )}
                        {recurrenceEndMode === 'date' && (
                          <DatePicker
                            label={formatMessage({
                              id: 'addTransaction.endDate',
                            })}
                            name="recurringEndDate"
                            value={recurringEndDate || null}
                            onChange={handleRecurringEndDateChange}
                            minDate={date}
                            format={DATE_FORMATS.YYYY_MM_DD}
                            slotProps={{ textField: { required: true } }}
                          />
                        )}
                      </Stack>
                    </Grid>
                  )}
                  {onRevealChange && !isSeries && (
                    <Grid item xs={12}>
                      <Divider sx={{ mb: 1 }} />
                      <FormControlLabel
                        labelPlacement="start"
                        sx={{
                          width: '100%',
                          mx: 0,
                          justifyContent: 'space-between',
                        }}
                        label={
                          <Stack
                            component="span"
                            direction="row"
                            alignItems="center"
                            spacing={1}
                          >
                            <GiftIcon fontSize="small" />
                            <span>
                              {formatMessage({ id: 'surprise.title' })}
                            </span>
                          </Stack>
                        }
                        control={
                          <Switch
                            inputProps={{ role: 'switch' }}
                            disabled={privateEdit || isRecurring || isSaving}
                            checked={revealDate !== undefined}
                            onChange={(_, checked) =>
                              onRevealChange(checked ? null : undefined)
                            }
                          />
                        }
                      />
                      {revealDate !== undefined && (
                        <Stack spacing={1} mt={1}>
                          <DatePicker
                            label={formatMessage({ id: 'surprise.date' })}
                            value={revealDate}
                            onChange={onRevealChange}
                            minDate={
                              privateEdit
                                ? startOfDay(new Date())
                                : addDays(startOfDay(new Date()), 1)
                            }
                            format={DATE_FORMATS.YYYY_MM_DD}
                            slotProps={{ textField: { required: true } }}
                          />
                          <Stack direction="row" flexWrap="wrap" gap={1}>
                            {holidayOptions(new Date()).map((holiday) => (
                              <Button
                                key={holiday.id}
                                variant="outlined"
                                size="small"
                                onClick={() => onRevealChange(holiday.date)}
                              >
                                {formatMessage({ id: holiday.id })}
                              </Button>
                            ))}
                          </Stack>
                          <FormHelperText>
                            {formatMessage(
                              {
                                id: privateEdit
                                  ? 'surprise.editHint'
                                  : 'surprise.hint',
                              },
                              {
                                zone: Intl.DateTimeFormat().resolvedOptions()
                                  .timeZone,
                              },
                            )}
                          </FormHelperText>
                        </Stack>
                      )}
                    </Grid>
                  )}
                </Grid>
              </TagsAndRecurrence>
            </Grid>
          </Grid>
        </form>
      </DialogContent>
      <DialogActions>
        <Button
          fullWidth
          type="submit"
          form="transaction-form"
          variant="contained"
          disabled={isSubmitDisabled || categoryNotReady}
          aria-busy={isSaving}
          startIcon={
            isSaving ? (
              <CircularProgress size={18} color="inherit" aria-hidden="true" />
            ) : undefined
          }
        >
          {formatMessage({
            id: isSaving
              ? 'common.saving'
              : isEditMode
                ? 'addTransaction.save'
                : 'addTransaction.add',
          })}
        </Button>
      </DialogActions>
    </ResponsiveDialog>
  );
};

export default AddTransactionModalView;
