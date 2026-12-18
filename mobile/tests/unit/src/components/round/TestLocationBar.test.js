import { fireEvent, render, screen } from '@testing-library/react-native';
import TestLocationBar from '../../../../../src/components/round/TestLocationBar';

const hole = { tee: [36.0, -121.0], green: { center: [36.004, -121.002] } };

it('moves you to the tee, the middle of the hole, or the green', () => {
  const onGo = jest.fn();
  render(<TestLocationBar hole={hole} onGo={onGo} />);
  expect(screen.getByText(/Test location/)).toBeTruthy();
  expect(screen.getByText(/Long-press the map/)).toBeTruthy();
  fireEvent.press(screen.getByText('Tee'));
  fireEvent.press(screen.getByText('Fairway'));
  fireEvent.press(screen.getByText('Green'));
  const [[tee], [middle], [green]] = onGo.mock.calls;
  expect(tee).toEqual([36.0, -121.0]);
  expect(middle[0]).toBeCloseTo(36.002, 9);
  expect(middle[1]).toBeCloseTo(-121.001, 9);
  expect(green).toEqual([36.004, -121.002]);
});

it('only offers the spots this hole has', () => {
  const onGo = jest.fn();
  const { rerender } = render(<TestLocationBar hole={{ tee: [36, -121], green: null }} onGo={onGo} />);
  expect(screen.getByLabelText('Go to tee')).toBeEnabled();
  expect(screen.getByLabelText('Go to fairway')).toBeDisabled();
  expect(screen.getByLabelText('Go to green')).toBeDisabled();
  rerender(<TestLocationBar hole={{ green: { center: [36, -121] } }} onGo={onGo} />);
  expect(screen.getByLabelText('Go to tee')).toBeDisabled();
  expect(screen.getByLabelText('Go to green')).toBeEnabled();
  rerender(<TestLocationBar hole={null} onGo={onGo} />);
  expect(screen.getByLabelText('Go to green')).toBeDisabled();
  fireEvent.press(screen.getByLabelText('Go to tee'));
  expect(onGo).not.toHaveBeenCalled();
});
