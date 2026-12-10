import { View } from 'react-native';

import { AppText, Card } from '@/components/ui/Card';

/**
 * A single dashboard metric: a glyph, a Space Grotesk numeral and an all-caps
 * label. Used on Stats so the screens share one compact number style.
 */
export function MetricTile({
  icon,
  value,
  label,
  className,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  className?: string;
}) {
  return (
    <Card className={['flex-1 gap-0.5 p-3', className].filter(Boolean).join(' ')}>
      <View className="flex-row items-center justify-between">
        <AppText variant="numeral">{value}</AppText>
        {icon}
      </View>
      <AppText variant="label" className="text-on-surface-variant">
        {label}
      </AppText>
    </Card>
  );
}
