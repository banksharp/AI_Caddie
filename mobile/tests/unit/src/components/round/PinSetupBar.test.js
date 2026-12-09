import { act, fireEvent, render, screen } from '@testing-library/react-native';
import PinSetupBar from '../../../../../src/components/round/PinSetupBar';

it('outside pin mode: Set or Edit green', () => {
  const onStartEdit = jest.fn();
  const { rerender } = render(<PinSetupBar holeNumber={3} hasGreen={false} pinMode={false} onStartEdit={onStartEdit} />);
  fireEvent.press(screen.getByText('Set green for hole 3'));
  expect(onStartEdit).toHaveBeenCalled();
  rerender(<PinSetupBar holeNumber={3} hasGreen pinMode={false} onStartEdit={onStartEdit} />);
  expect(screen.getByText('Edit green for hole 3')).toBeTruthy();
});

it('pin mode without a tap yet: save disabled; "Later" for a hole without a green', () => {
  const onCancel = jest.fn();
  render(<PinSetupBar holeNumber={5} hasGreen={false} pinMode onCancel={onCancel} onSave={jest.fn()} />);
  expect(screen.getByText('Tap the middle of the green for hole 5')).toBeTruthy();
  expect(screen.getByText('Save green')).toBeDisabled();
  fireEvent.press(screen.getByText('Later'));
  expect(onCancel).toHaveBeenCalled();
});

it('no cancel button when the hole has no green and no handler', () => {
  render(<PinSetupBar holeNumber={5} hasGreen={false} pinMode onSave={jest.fn()} />);
  expect(screen.queryByText('Later')).toBeNull();
});

it('saves with the chosen par, resetting par on a new hole', async () => {
  let finish;
  const onSave = jest.fn(() => new Promise((r) => { finish = r; }));
  const { rerender } = render(
    <PinSetupBar holeNumber={5} hasGreen pinMode pendingCenter={[1, 2]} defaultPar={3} onCancel={jest.fn()} onSave={onSave} />,
  );
  expect(screen.getByText('Green set. Adjust by tapping again.')).toBeTruthy();
  expect(screen.getByText('Cancel')).toBeTruthy();
  fireEvent.press(screen.getByText('5'));
  fireEvent.press(screen.getByText('Save green'));
  expect(onSave).toHaveBeenCalledWith({ par: 5 });
  expect(screen.queryByText('Save green')).toBeNull(); // spinner while saving
  await act(async () => finish());
  expect(screen.getByText('Save green')).toBeTruthy();
  rerender(<PinSetupBar holeNumber={6} hasGreen pinMode pendingCenter={[1, 2]} onCancel={jest.fn()} onSave={onSave} />);
  fireEvent.press(screen.getByText('Save green'));
  expect(onSave).toHaveBeenLastCalledWith({ par: 4 });
  await act(async () => finish());
});

it('the button comes back after a save finishes', async () => {
  const onSave = jest.fn(async () => {});
  render(<PinSetupBar holeNumber={1} hasGreen pinMode pendingCenter={[1, 2]} onCancel={jest.fn()} onSave={onSave} />);
  await act(async () => fireEvent.press(screen.getByText('Save green')));
  expect(screen.getByText('Save green')).toBeEnabled();
});
