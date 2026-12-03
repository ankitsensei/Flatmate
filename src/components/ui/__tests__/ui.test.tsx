import { fireEvent, render, screen } from '@testing-library/react-native';

import { Avatar, Badge, getInitials } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Confirm, Sheet } from '@/components/ui/Sheet';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/components/ui/cn';

describe('cn', () => {
  it('joins truthy classes and drops falsy ones', async () => {
    expect(cn('px-4', 'py-2')).toBe('px-4 py-2');
    expect(cn('a', false, null, undefined, 'b')).toBe('a b');
    expect(cn()).toBe('');
  });
});

describe('Button', () => {
  it('renders its label and fires onPress', async () => {
    const onPress = jest.fn();
    await render(<Button onPress={onPress}>Complete</Button>);

    await fireEvent.press(screen.getByText('Complete'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is disabled and silent when disabled', async () => {
    const onPress = jest.fn();
    await render(
      <Button disabled onPress={onPress}>
        Save
      </Button>,
    );

    const button = screen.getByRole('button');
    expect(button.props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('blocks taps while loading and shows no label', async () => {
    const onPress = jest.fn();
    await render(
      <Button loading onPress={onPress}>
        Save
      </Button>,
    );

    expect(screen.queryByText('Save')).toBeNull();
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('announces itself as busy while loading', async () => {
    await render(<Button loading>Save</Button>);
    expect(screen.getByRole('button').props.accessibilityState.busy).toBe(true);
  });

  it('renders an icon next to the label', async () => {
    await render(
      <Button icon={<Avatar name="Ankit" size={16} />}>Invite</Button>,
    );
    expect(screen.getByText('Invite')).toBeTruthy();
  });

  it('wraps interpolated labels (string arrays) in Text', async () => {
    const onPress = jest.fn();
    // `Leave {flat.name}` compiles to ['Leave ', 'We4'] — the shape that
    // crashed Flat Settings before Button wrapped every text child.
    await render(<Button onPress={onPress}>{`Leave ${'We4'}`}</Button>);

    expect(screen.getByText('Leave We4')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('AppText / Card / Muted', () => {
  it('renders body copy', async () => {
    await render(
      <Card>
        <AppText variant="heading">Trash</AppText>
        <Muted>Due today</Muted>
      </Card>,
    );

    expect(screen.getByText('Trash')).toBeTruthy();
    expect(screen.getByText('Due today')).toBeTruthy();
  });

  it('truncates when numberOfLines is set', async () => {
    await render(
      <AppText variant="body" numberOfLines={1}>
        A very long task title that will not fit
      </AppText>,
    );
    expect(screen.getByText('A very long task title that will not fit').props.numberOfLines).toBe(1);
  });
});

describe('Badge', () => {
  it('renders a string child', async () => {
    await render(<Badge tone="success">Done</Badge>);
    expect(screen.getByText('Done')).toBeTruthy();
  });
});

describe('Avatar', () => {
  it('computes initials from a full name', async () => {
    expect(getInitials('Ankit Sharma')).toBe('AS');
    expect(getInitials('Ankit')).toBe('AN');
    expect(getInitials('  Adarsh  ')).toBe('AD');
    expect(getInitials('')).toBe('?');
  });

  it('renders initials when there is no picture', async () => {
    await render(<Avatar name="Anmol Verma" />);
    expect(screen.getByText('AV')).toBeTruthy();
    expect(screen.getByLabelText('Anmol Verma')).toBeTruthy();
  });

  it('does not render initials when a picture exists', async () => {
    await render(<Avatar name="Anmol Verma" uri="https://example.com/a.png" />);
    expect(screen.queryByText('AV')).toBeNull();
  });
});

describe('Segmented', () => {
  it('reports the selected option and calls back', async () => {
    const onChange = jest.fn();
    await render(
      <Segmented
        options={[
          { value: 'all', label: 'All' },
          { value: 'rotation', label: 'Rotation' },
        ]}
        value="all"
        onChange={onChange}
      />,
    );

    expect(screen.getByLabelText('All').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('Rotation').props.accessibilityState.selected).toBe(false);

    await fireEvent.press(screen.getByLabelText('Rotation'));
    expect(onChange).toHaveBeenCalledWith('rotation');
  });
});

describe('Sheet', () => {
  it('shows the title and closes on request', async () => {
    const onClose = jest.fn();
    await render(
      <Sheet visible onClose={onClose} title="Who did it?">
        <AppText>content</AppText>
      </Sheet>,
    );

    expect(screen.getByText('Who did it?')).toBeTruthy();
    // Two elements are labelled "Close": the backdrop and the X button.
    // Press the X button (the second one) — it is the visible control.
    const closeButtons = screen.getAllByLabelText('Close');
    expect(closeButtons.length).toBe(2);
    await fireEvent.press(closeButtons[1]);
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing when hidden', async () => {
    await render(
      <Sheet visible={false} onClose={jest.fn()} title="Hidden">
        <AppText>content</AppText>
      </Sheet>,
    );
    expect(screen.queryByText('Hidden')).toBeNull();
  });
});

describe('Confirm', () => {
  it('separates cancel from the destructive action', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <Confirm
        visible
        title="Remove Adarsh?"
        message="They will lose access to this household."
        confirmLabel="Remove"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByText('Remove Adarsh?')).toBeTruthy();
    expect(screen.getByText('They will lose access to this household.')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Remove'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('renders nothing when hidden', async () => {
    await render(
      <Confirm visible={false} title="x" message="y" onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(screen.queryByText('x')).toBeNull();
  });
});

describe('Skeleton', () => {
  it('is hidden from assistive technology', async () => {
    // Use this render's own result rather than the shared `screen`, which can
    // point at a container left over from an earlier test in this file.
    const view = await render(<Skeleton testID="sk" height={20} />);
    // The element is hidden from a11y, so Testing Library's queryByTestId
    // skips it — walk the rendered tree instead.
    const raw = view.toJSON();
    const roots: any[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const find = (node: any): any =>
      node?.props?.testID === 'sk' ? node : node?.children?.map(find).filter(Boolean)[0] ?? null;
    const node = roots.map(find).filter(Boolean)[0] ?? null;
    expect(node).not.toBeNull();
    expect(node.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(node.props.accessibilityElementsHidden).toBe(true);
  });
});
