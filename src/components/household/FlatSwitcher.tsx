import { Check, ChevronRight, Home, Plus, UserPlus } from '@/components/ui/icons';
import { Pressable, View } from 'react-native';

import { AppText, Card, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import type { MyHousehold } from '@/lib/queries/household';

/**
 * "Your flats" — every household the signed-in user belongs to.
 *
 * The app can hold several memberships at once; this is the one place that
 * makes them visible and lets the user switch which flat every tab works
 * against. The actions below add another membership without signing out.
 */
export function FlatSwitcher({
  households,
  activeId,
  onSelect,
  onJoin,
  onCreate,
}: {
  households: MyHousehold[];
  activeId: string | null;
  onSelect: (householdId: string) => void;
  onJoin: () => void;
  onCreate: () => void;
}) {
  return (
    <View className="gap-3">
      <Card className="overflow-hidden p-0">
        {households.map((household, index) => {
          const isActive = household.id === activeId;
          const last = index === households.length - 1;
          return (
            <Pressable
              key={household.id}
              onPress={() => onSelect(household.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={
                isActive
                  ? `${household.name}, currently active`
                  : `Switch to ${household.name}`
              }
              className={cn(
                'flex-row items-center gap-3 px-4 py-3.5 active:opacity-70',
                !last && 'border-b border-border',
              )}
            >
              <Home size={17} color={isActive ? '#F7A5A5' : '#A1A1AA'} />
              <View className="flex-1">
                <AppText
                  variant="subheading"
                  className={isActive ? 'text-primary' : undefined}
                  numberOfLines={1}
                >
                  {household.name}
                </AppText>
                <Muted className="text-2xs">
                  {household.role === 'admin' ? 'Admin' : 'Member'}
                  {isActive ? ' · active' : ''}
                </Muted>
              </View>
              {isActive ? (
                <Check size={16} color="#F7A5A5" />
              ) : (
                <ChevronRight size={15} color="#52525B" />
              )}
            </Pressable>
          );
        })}
      </Card>

      <Card className="overflow-hidden p-0">
        <FlatActionRow
          icon={<UserPlus size={17} color="#A1A1AA" />}
          label="Join another flat"
          hint="Use an invite code from another flat"
          onPress={onJoin}
        />
        <FlatActionRow
          icon={<Plus size={17} color="#A1A1AA" />}
          label="Create another flat"
          hint="Start a separate flat or space"
          onPress={onCreate}
          last
        />
      </Card>
    </View>
  );
}

function FlatActionRow({
  icon,
  label,
  hint,
  onPress,
  last = false,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={cn(
        'flex-row items-center gap-3 px-4 py-3.5 active:opacity-70',
        !last && 'border-b border-border',
      )}
    >
      {icon}
      <View className="flex-1">
        <AppText variant="subheading">{label}</AppText>
        <Muted className="text-2xs">{hint}</Muted>
      </View>
      <ChevronRight size={15} color="#52525B" />
    </Pressable>
  );
}
