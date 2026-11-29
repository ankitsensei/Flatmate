import { Image, Text, View } from 'react-native';

import { cn } from '@/components/ui/cn';

/** Small status pill: completed / pending / overdue / neutral. */
type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'primary';

const TONES: Record<Tone, string> = {
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  neutral: 'bg-surface-sunken dark:bg-dsurface-sunken text-surface-muted dark:text-dsurface-muted',
  primary: 'bg-primary-100 dark:bg-primary-950 text-primary-700 dark:text-primary-300',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <View
      className={cn(
        'flex-row items-center gap-1 self-start rounded-pill px-2.5 py-1',
        TONES[tone],
        className,
      )}
    >
      {typeof children === 'string' ? (
        <Text className="text-2xs font-semibold uppercase tracking-wide">{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

/**
 * Initials avatar. Falls back to a coloured circle when there is no picture,
 * so the UI never shows a broken image.
 */
export function Avatar({
  name,
  uri,
  size = 36,
  className,
}: {
  name: string;
  uri?: string | null;
  size?: number;
  className?: string;
}) {
  const initials = getInitials(name);

  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        accessibilityLabel={name}
      />
    );
  }

  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2 }}
      className={cn('items-center justify-center bg-primary-100 dark:bg-primary-950', className)}
      accessibilityLabel={name}
    >
      <Text
        style={{ fontSize: size * 0.36 }}
        className="font-bold text-primary-700 dark:text-primary-300"
      >
        {initials}
      </Text>
    </View>
  );
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}
