import { X } from '@/components/ui/icons';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Bottom sheet built on the platform Modal — no extra dependency.
 *
 * Flat surface, hairline top border and a small grabber. Used for pickers
 * (member select, date filters, rotation actions).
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
      <View className="flex-1 justify-end bg-black/60">
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Close" />
        <View className="max-h-[85%] rounded-t-xl border-t border-border bg-surface pb-6">
          <SafeAreaView edges={['bottom']}>
            <View className="items-center pt-3">
              <View className="h-1 w-10 rounded-full bg-border" />
            </View>
            <View className="flex-row items-center justify-between px-5 pb-3 pt-3">
              <AppText variant="heading" className="flex-1 uppercase" numberOfLines={1}>
                {title}
              </AppText>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-alt active:opacity-70"
              >
                <X size={16} color="#FAFAFA" />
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
      <View className="flex-1 items-center justify-center bg-black/60 px-8">
        <View className="w-full gap-3 rounded-xl border border-border bg-surface p-6">
          <AppText variant="heading" className="uppercase">
            {title}
          </AppText>
          <AppText variant="body" className="leading-6 text-on-surface-variant">
            {message}
          </AppText>

          <View className="mt-2 flex-row gap-3">
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              className="flex-1 items-center justify-center rounded-full border border-border bg-surface-alt py-3 active:opacity-70"
            >
              <AppText variant="label" className="text-on-surface">
                {cancelLabel}
              </AppText>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              disabled={loading}
              accessibilityRole="button"
              className={cn(
                'flex-1 items-center justify-center rounded-full py-3 active:opacity-80',
                loading && 'opacity-60',
                destructive ? 'bg-error' : 'bg-primary',
              )}
            >
              <AppText
                variant="label"
                className={destructive ? 'text-white' : 'text-[#1A1A1C]'}
              >
                {confirmLabel}
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
