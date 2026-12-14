'use client';

import type { ReactNode } from 'react';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import {
  enUS as english,
  ukUA as ukrainian,
} from '@mui/x-date-pickers/locales';
import { enUS, uk } from 'date-fns/locale';
import { useIntl } from 'react-intl';

export default function LocalizedPickers({
  children,
}: {
  children: ReactNode;
}) {
  const { locale } = useIntl();
  const isUkrainian = locale === 'uk-UA';
  const labels = isUkrainian ? ukrainian : english;

  return (
    <LocalizationProvider
      dateAdapter={AdapterDateFns}
      adapterLocale={isUkrainian ? uk : enUS}
      localeText={
        labels.components.MuiLocalizationProvider.defaultProps.localeText
      }
    >
      {children}
    </LocalizationProvider>
  );
}
