import { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Loading skeleton.
 *
 * A single gently pulsing block. Screens use these instead of spinners so the
 * layout of the loaded content is already visible while data arrives.
 */
export function Skeleton({
  className,
  width,
  height = 16,
  radius = 8,
  testID,
}: {
  className?: string;
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  testID?: string;
}) {
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ opacity, borderRadius: radius, height }, width ? { width } : null]}
      className={cn(
        'bg-surface-sunken dark:bg-dsurface-sunken',
        !width && 'w-full',
        className,
      )}
    />
  );
}

/** Skeleton shaped like a task card. */
export function CardSkeleton() {
  return (
    <View className="rounded-card border border-surface-border/70 dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised p-4 gap-3">
      <View className="flex-row items-center gap-3">
        <Skeleton width={40} height={40} radius={12} />
        <View className="flex-1 gap-2">
          <Skeleton width="70%" height={14} />
          <Skeleton width="40%" height={12} />
        </View>
        <Skeleton width={56} height={24} radius={999} />
      </View>
    </View>
  );
}

export function ListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View className="gap-3">
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} />
      ))}
    </View>
  );
}
