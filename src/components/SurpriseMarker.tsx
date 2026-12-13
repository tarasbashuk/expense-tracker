'use client';

import { Box, Tooltip } from '@mui/material';
import { useIntl } from 'react-intl';
import { GiftIcon } from './shared/icons';

export default function SurpriseMarker({ size = 19 }: { size?: number }) {
  const { formatMessage } = useIntl();
  const label = formatMessage({ id: 'surprise.title' });

  return (
    <Tooltip title={label} arrow>
      <Box
        component="span"
        role="img"
        aria-label={label}
        sx={{
          display: 'inline-flex',
          flexShrink: 0,
          verticalAlign: 'middle',
          color: 'secondary.main',
          cursor: 'help',
        }}
      >
        <GiftIcon sx={{ fontSize: size }} />
      </Box>
    </Tooltip>
  );
}
