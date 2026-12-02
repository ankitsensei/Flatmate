import { Image, Text, View } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Micro status tag: rounded-sm, all-caps Plus Jakarta 700, 10% tone wash.
 * Deliberately squarer than buttons and chips so it reads as metadata.
 */
type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'primary';

const TONES: Record<Tone, { bg: string; text: string }> = {
  success: { bg: 'bg-success/10', text: 'text-success' },
  warning: { bg: 'bg-accent/10', text: 'text-accent' },
  danger: { bg: 'bg-error/10', text: 'text-error' },
  neutral: { bg: 'bg-surface-alt', text: 'text-on-surface-variant' },
  primary: { bg: 'bg-primary/10', text: 'text-primary' },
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
        'flex-row items-center gap-1 self-start rounded-sm px-2 py-1',
        TONES[tone].bg,
        className,
      )}
    >
      {typeof children === 'string' ? (
        <Text className={cn('font-label text-3xs uppercase tracking-[1px]', TONES[tone].text)}>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

/**
 * Square-cropped natural-colour avatar with a hairline border. Falls back to
 * initials on the raised surface when there is no picture, so the UI never
 * shows a broken image.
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
      <View
        style={{ width: size, height: size, borderRadius: size / 2 }}
        className={cn('overflow-hidden border border-border bg-surface-alt', className)}
      >
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          accessibilityLabel={name}
        />
      </View>
    );
  }

  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2 }}
      className={cn(
        'items-center justify-center border border-border bg-surface-alt',
        className,
      )}
      accessibilityLabel={name}
    >
      <Text
        style={{ fontSize: size * 0.36 }}
        className="font-label text-primary"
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
