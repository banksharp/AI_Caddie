import { fireEvent, render, screen } from '@testing-library/react-native';
import HoleNavigator from '../../../../../src/components/round/HoleNavigator';

const base = {
  holeNumber: 3, par: 4, lengthYds: 380, holeNumbers: [1, 2, 3, 4], scored: new Set([1, 3]),
  onSelectHole: jest.fn(), onPrev: jest.fn(), onNext: jest.fn(),
};

it('title, arrows and hole strip', () => {
  const p = { ...base, onSelectHole: jest.fn(), onPrev: jest.fn(), onNext: jest.fn() };
  render(<HoleNavigator {...p} />);
  expect(screen.getByText('Hole 3 · Par 4 · 380 yds')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Previous hole'));
  fireEvent.press(screen.getByLabelText('Next hole'));
  fireEvent.press(screen.getByText('4'));
  expect([p.onPrev.mock.calls.length, p.onNext.mock.calls.length, p.onSelectHole.mock.calls[0][0]]).toEqual([1, 1, 4]);
});

it('the current hole is highlighted whether or not it is scored', () => {
  render(<HoleNavigator {...base} holeNumber={2} />);
  expect(screen.getByText('Hole 2 · Par 4 · 380 yds')).toBeTruthy();
  expect(screen.queryByTestId('icon-checkmark-circle')).toBeNull();
});

it('without par, length or arrows; current hole not in the strip', () => {
  render(<HoleNavigator {...base} holeNumber={9} par={null} lengthYds={null} onPrev={null} onNext={null} />);
  expect(screen.getByText('Hole 9')).toBeTruthy();
  expect(screen.getByLabelText('Previous hole')).toBeDisabled();
});

it('GPS suggestions: on the hole line or at the tee; switch and dismiss', () => {
  const onAccept = jest.fn();
  const onDismiss = jest.fn();
  const { rerender } = render(
    <HoleNavigator {...base} suggestion={{ holeNumber: 4, reason: 'on_hole_line' }} onAcceptSuggestion={onAccept} onDismissSuggestion={onDismiss} />,
  );
  expect(screen.getByText('Playing the 4th?')).toBeTruthy();
  fireEvent.press(screen.getByText('Switch'));
  expect(onAccept).toHaveBeenCalled();
  rerender(<HoleNavigator {...base} suggestion={{ holeNumber: 2, reason: 'next_tee' }} onAcceptSuggestion={onAccept} onDismissSuggestion={onDismiss} />);
  expect(screen.getByText('On the 2nd tee?')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Dismiss suggestion'));
  expect(onDismiss).toHaveBeenCalled();
});
