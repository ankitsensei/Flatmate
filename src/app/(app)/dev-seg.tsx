// TEMPORARY REPRO SCREEN — delete before committing.
import { useEffect, useState } from 'react';

import { AppText, Muted } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';

const OPTIONS = [
  { value: 'all' as const, label: 'All' },
  { value: 'fixed_weekly' as const, label: 'Fixed' },
  { value: 'daily_shared' as const, label: 'Shared' },
  { value: 'rotation' as const, label: 'Rotation' },
  { value: 'on_demand' as const, label: 'On demand' },
];

export default function DevSeg() {
  const [value, setValue] = useState<(typeof OPTIONS)[number]['value']>('all');

  // Same thing a tap does: change the selected pill after the first render.
  useEffect(() => {
    const t = setTimeout(() => setValue('fixed_weekly'), 1500);
    return () => clearTimeout(t);
  }, []);

  return (
    <Screen title="DEV — segmented repro">
      <Segmented options={OPTIONS} value={value} onChange={setValue} size="sm" />
      <Muted className="text-2xs">value: {value}</Muted>
      <AppText variant="body">If this page shows a red error, the crash is reproduced.</AppText>
    </Screen>
  );
}
