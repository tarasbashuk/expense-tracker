'use client';

import { GiftIcon } from './shared/icons';
import SurpriseMarker from '@/components/SurpriseMarker';
import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { useIntl } from 'react-intl';
import {
  closeSurpriseAccess,
  confirmSurpriseCode,
  getSurprises,
  requestSurpriseCode,
} from '@/app/actions/surpriseAccess';
import deleteTransaction from '@/app/actions/deleteTransaction';
import { useTransactions } from '@/context/TranasctionsContext';
import { formatCurrency } from '@/lib/formatCurrency';
import type { Transaction } from '@/lib/tags';
import AddTransactionModal from './AddTransactionModal/AddTransactionModal';

type Grant = { token: string; expiresAt: number };

function AccessDialog({ close }: { close: () => void }) {
  const { formatMessage, formatDate, locale } = useIntl();
  const { requestTransactionsRefresh } = useTransactions();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [grant, setGrant] = useState<Grant>();
  const [rows, setRows] = useState<Transaction[]>();
  const [editing, setEditing] = useState<Transaction>();
  const [deleting, setDeleting] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const remaining = grant
    ? Math.max(0, Math.ceil((grant.expiresAt - now) / 1000))
    : 0;
  const message = (id: string) => formatMessage({ id: 'surprise.' + id });

  useEffect(() => {
    if (!grant) return;

    const tick = () => {
      const current = Date.now();

      if (current >= grant.expiresAt) {
        close();

        return;
      }

      setNow(current);
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [grant, close]);

  const lock = () => {
    if (grant) void closeSurpriseAccess(grant.token).catch(() => undefined);

    close();
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');

    try {
      await action();
    } catch {
      setError('surprise.failed');
    } finally {
      setBusy(false);
    }
  };

  const request = async () => {
    const result = await requestSurpriseCode();

    if (result.error) {
      setError(result.error);

      return;
    }

    setCode('');
    setSent(true);
  };

  const load = async (token: string) => {
    setRows(undefined);

    const result = await getSurprises(token);

    if (result.error) {
      setError(result.error);

      return;
    }

    setRows(result.transactions);
  };

  const confirm = async () => {
    const result = await confirmSurpriseCode(code);
    setCode('');

    if (!result.token) {
      setError(result.error ?? 'surprise.failed');

      return;
    }

    setNow(Date.now());
    setGrant({ token: result.token, expiresAt: result.expiresAt });
    await load(result.token);
  };

  const remove = async (id: string, token: string) => {
    const result = await deleteTransaction(id, token);

    if (result.error) {
      setError('common.saveFailed');

      return;
    }

    setDeleting(undefined);
    setRows((current) => current?.filter((row) => row.id !== id));
    requestTransactionsRefresh();
  };

  if (editing && grant) {
    return (
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <AddTransactionModal
          privateEdit={{
            transaction: editing,
            token: grant.token,
            onClose: (saved) => {
              setEditing(undefined);

              if (saved) void run(() => load(grant.token));
            },
          }}
        />
      </LocalizationProvider>
    );
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={busy ? undefined : lock}
      aria-labelledby="access-title"
    >
      <DialogTitle
        id="access-title"
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
      >
        <GiftIcon />
        {message(grant ? 'list' : sent ? 'verify' : 'warning')}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && (
            <Alert severity="error">{formatMessage({ id: error })}</Alert>
          )}
          {!grant && (
            <Typography>
              {message(sent ? 'instructions' : 'explain')}
            </Typography>
          )}
          {sent && !grant && (
            <TextField
              autoFocus
              label={message('code')}
              autoComplete="one-time-code"
              value={code}
              inputProps={{ inputMode: 'numeric', maxLength: 6 }}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter' && code.length === 6 && !busy)
                  void run(confirm);
              }}
            />
          )}
          {grant && (
            <>
              <Typography color="text.secondary">
                {message('time')} {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, '0')}
              </Typography>
              {rows?.length === 0 && (
                <Typography>{message('empty')}</Typography>
              )}
              {rows?.map((row) => (
                <Stack
                  key={row.id}
                  spacing={1}
                  sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}
                >
                  <Stack direction="row" justifyContent="space-between" gap={1}>
                    <Stack
                      direction="row"
                      alignItems="center"
                      spacing={1}
                      minWidth={0}
                    >
                      <SurpriseMarker />
                      <Typography
                        fontWeight={600}
                        sx={{ overflowWrap: 'anywhere' }}
                      >
                        {row.text}
                      </Typography>
                    </Stack>
                    <Typography whiteSpace="nowrap">
                      {row.type === 'Expense' ? '−' : '+'}
                      {formatCurrency(row.amount, row.currency, { locale })}
                    </Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {formatDate(row.date, { timeZone: 'UTC' })} ·{' '}
                    {message('date')}{' '}
                    {formatDate(row.hiddenUntil!, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </Typography>
                  {deleting === row.id && (
                    <Alert severity="warning">{message('deletePrompt')}</Alert>
                  )}
                  <Stack
                    direction="row"
                    justifyContent="flex-end"
                    gap={1}
                    flexWrap="wrap"
                  >
                    {deleting === row.id ? (
                      <>
                        <Button
                          variant="outlined"
                          disabled={busy}
                          onClick={() => setDeleting(undefined)}
                        >
                          {formatMessage({ id: 'common.cancel' })}
                        </Button>
                        <Button
                          disabled={busy}
                          color="error"
                          variant="contained"
                          onClick={() => run(() => remove(row.id, grant.token))}
                        >
                          {formatMessage({ id: 'common.delete' })}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="contained"
                          disabled={busy}
                          onClick={() => setEditing(row)}
                        >
                          {formatMessage({ id: 'common.edit' })}
                        </Button>
                        <Button
                          disabled={busy}
                          color="error"
                          variant="contained"
                          onClick={() => setDeleting(row.id)}
                        >
                          {formatMessage({ id: 'common.delete' })}
                        </Button>
                      </>
                    )}
                  </Stack>
                </Stack>
              ))}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions disableSpacing sx={{ flexWrap: 'wrap', gap: 1, p: 2 }}>
        <Button
          variant={grant ? 'contained' : 'outlined'}
          disabled={busy && !grant}
          onClick={lock}
        >
          {grant ? message('lock') : message('keep')}
        </Button>
        {!sent && !grant && (
          <Button
            variant="outlined"
            disabled={busy}
            onClick={() => {
              setError('');
              setSent(true);
            }}
          >
            {message('haveCode')}
          </Button>
        )}
        {!grant && (
          <Button
            disabled={busy}
            variant={sent ? 'outlined' : 'contained'}
            onClick={() => run(request)}
          >
            {message(sent ? 'resend' : 'send')}
          </Button>
        )}
        {sent && !grant && (
          <Button
            variant="contained"
            disabled={busy || code.length !== 6}
            onClick={() => run(confirm)}
          >
            {message('open')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export default function SurpriseAccess() {
  const [open, setOpen] = useState(false);
  const { formatMessage } = useIntl();

  return (
    <>
      <Button
        startIcon={<GiftIcon />}
        color="inherit"
        onClick={() => setOpen(true)}
      >
        {formatMessage({ id: 'surprise.list' })}
      </Button>
      {open && <AccessDialog close={() => setOpen(false)} />}
    </>
  );
}
