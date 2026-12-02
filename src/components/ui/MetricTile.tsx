import { View } from 'react-native';

import { AppText, Card } from '@/components/ui/Card';

/**
 * A single dashboard metric: coloured dot, small glyph, Space Grotesk numeral
 * and an all-caps label. Used on Home and Stats so the two screens read as one
 * system.
 */
export function MetricTile({
  icon,
  value,
  label,
  tint,
  className,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  tint: string;
  className?: string;
}) {
  return (
    <Card className={['flex-1 gap-2 p-4', className].filter(Boolean).join(' ')}>
      <View className="flex-row items-center justify-between">
        <View className="h-2 w-2 rounded-full" style={{ backgroundColor: tint }} />
        {icon}
      </View>
      <AppText variant="numeral">{value}</AppText>
      <AppText variant="label" className="text-on-surface-variant">
        {label}
      </AppText>
    </Card>
  );
}
