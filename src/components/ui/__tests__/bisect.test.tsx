import { fireEvent, render, screen } from '@testing-library/react-native';
import { Confirm } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';

it('a: visible modal then skeleton', async () => {
  const view = await render(
    <Confirm visible title="t" message="m" onConfirm={jest.fn()} onCancel={jest.fn()} />,
  );
  view.unmount();
  const s = await render(<Skeleton testID="sk" />);
  expect(s.toJSON()).not.toBeNull();
});

it('b: visible modal + presses then skeleton', async () => {
  const view = await render(
    <Confirm visible title="t" message="m" onConfirm={jest.fn()} onCancel={jest.fn()} />,
  );
  fireEvent.press(screen.getByText('Cancel'));
  view.unmount();
  const s = await render(<Skeleton testID="sk" />);
  expect(s.toJSON()).not.toBeNull();
});
