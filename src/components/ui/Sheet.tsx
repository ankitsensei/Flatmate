import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Bottom sheet built on the platform Modal — no extra dependency.
 * Used for pickers (member select, date filters, rotation actions).
 */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View className="flex-1 justify-end bg-black/45">
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Close" />
        <View className="max-h-[85%] rounded-t-3xl bg-surface-raised dark:bg-dsurface-raised pb-6">
          <SafeAreaView edges={['bottom']}>
            <View className="flex-row items-center justify-between px-5 pb-3 pt-4">
              <AppText variant="heading" className="flex-1" numberOfLines={1}>
                {title}
              </AppText>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                className="h-9 w-9 items-center justify-center rounded-full bg-surface-sunken dark:bg-dsurface-sunken active:opacity-80"
              >
                <X size={18} className="text-neutral-700 dark:text-neutral-200" />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
            {footer ? <View className="mt-3 px-5">{footer}</View> : null}
          </SafeAreaView>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Confirmation dialog. Destructive actions must always go through this.
 */
export function Confirm({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View className="flex-1 items-center justify-center bg-black/45 px-8">
        <View
          className={cn(
            'w-full gap-3 rounded-3xl bg-surface-raised dark:bg-dsurface-raised p-6',
            'border border-surface-border/70 dark:border-dsurface-border',
          )}
        >
          <AppText variant="heading">{title}</AppText>
          <AppText variant="body" className="text-surface-muted dark:text-dsurface-muted leading-6">
            {message}
          </AppText>

          <View className="mt-2 flex-row gap-3">
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              className="flex-1 items-center justify-center rounded-xl bg-surface-sunken dark:bg-dsurface-sunken py-3 active:opacity-80"
            >
              <AppText variant="subheading" className="text-neutral-700 dark:text-neutral-200">
                {cancelLabel}
              </AppText>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              disabled={loading}
              accessibilityRole="button"
              className={cn(
                'flex-1 items-center justify-center rounded-xl py-3 active:opacity-85',
                loading && 'opacity-60',
                destructive ? 'bg-danger' : 'bg-primary-600',
              )}
            >
              <AppText variant="subheading" className="text-white">
                {confirmLabel}
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Full-screen modal route wrapper used by pickers opened from a sheet.
 * Kept here so screens don't each reinvent the transition.
 */
export function useDismiss() {
  return () => router.back();
}
