import { fireEvent, render, screen } from '@testing-library/react-native';

import { FlatSwitcher } from '@/components/household/FlatSwitcher';
import type { MyHousehold } from '@/lib/queries/household';

const households: MyHousehold[] = [
  {
    id: 'h-1',
    name: 'We4',
    timezone: 'Asia/Kolkata',
    created_by: 'u-1',
    role: 'admin',
    archived_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'h-2',
    name: 'Goa House',
    timezone: 'Asia/Kolkata',
    created_by: 'u-2',
    role: 'member',
    archived_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

describe('FlatSwitcher', () => {
  it('marks the active flat and switches to another one', async () => {
    const onSelect = jest.fn();
    await render(
      <FlatSwitcher
        households={households}
        activeId="h-1"
        onSelect={onSelect}
        onJoin={jest.fn()}
        onCreate={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('We4, currently active')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Switch to Goa House'));
    expect(onSelect).toHaveBeenCalledWith('h-2');
  });

  it('offers join and create without signing out', async () => {
    const onJoin = jest.fn();
    const onCreate = jest.fn();
    await render(
      <FlatSwitcher
        households={households}
        activeId="h-1"
        onSelect={jest.fn()}
        onJoin={onJoin}
        onCreate={onCreate}
      />,
    );

    await fireEvent.press(screen.getByLabelText('Join another flat'));
    await fireEvent.press(screen.getByLabelText('Create another flat'));
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledTimes(1);
  });
});
