'use client';

import { useRef, useState } from 'react';
import {
  Box,
  Button,
  DialogActions,
  DialogContent,
  Typography,
} from '@mui/material';
import { Trash2 } from 'lucide-react';
import { useIntl } from 'react-intl';
import { toast } from '@/lib/toast';
import ResponsiveDialog, { FormTitle } from './ResponsiveDialog';

type Item = { id: string; text: string } | { id: string; label: string };

export default function useDeleteConfirmation<T extends Item>(
  items: T[],
  remove: (_item: T) => Promise<void>,
) {
  const { formatMessage } = useIntl();
  const [selected, setSelected] = useState<T>();
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);

  const requestDelete = (id: string) => {
    setSelected(items.find((item) => item.id === id));
  };

  const cancel = () => {
    if (!deleting.current) setSelected(undefined);
  };

  const confirm = async () => {
    if (!selected || deleting.current) return;

    deleting.current = true;
    setBusy(true);

    try {
      await remove(selected);
    } catch {
      toast.error(formatMessage({ id: 'common.saveFailed' }));
    } finally {
      deleting.current = false;
      setBusy(false);
      setSelected(undefined);
    }
  };

  const isTemplate = selected && 'label' in selected;
  const dialog = selected && (
    <ResponsiveDialog
      open
      maxWidth="xs"
      onClose={cancel}
      aria-describedby="delete-description"
    >
      <FormTitle onClose={cancel} disabled={busy}>
        {formatMessage({
          id: isTemplate
            ? 'home.deleteTemplateTitle'
            : 'transactions.deleteTitle',
        })}
      </FormTitle>
      <DialogContent>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            p: 2,
            borderRadius: 2,
            bgcolor: 'action.hover',
          }}
        >
          <Box sx={{ display: 'flex', color: 'error.main' }}>
            <Trash2 size={22} aria-hidden />
          </Box>
          <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
            {isTemplate ? selected.label : selected.text}
          </Typography>
        </Box>
        <Typography id="delete-description" color="text.secondary" mt={2}>
          {formatMessage({
            id: isTemplate
              ? 'home.deleteTemplateHint'
              : 'transactions.deleteHint',
          })}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button autoFocus variant="outlined" disabled={busy} onClick={cancel}>
          {formatMessage({ id: 'common.cancel' })}
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={busy}
          aria-busy={busy}
          onClick={confirm}
        >
          {formatMessage({ id: 'common.delete' })}
        </Button>
      </DialogActions>
    </ResponsiveDialog>
  );

  return { requestDelete, dialog };
}
