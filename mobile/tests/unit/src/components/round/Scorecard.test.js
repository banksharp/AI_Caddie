import { fireEvent, render, screen } from '@testing-library/react-native';
import Scorecard from '../../../../../src/components/round/Scorecard';

const holes = [
  { hole_number: 1, par: 4, strokes: 6, score_vs_par: 2, fairway_hit: true, gir: false },
  { hole_number: 2, par: null, strokes: 3, score_vs_par: null, fairway_hit: false, gir: true, pending: true },
  { hole_number: 3, par: 4, strokes: 3, score_vs_par: -1 },
];

it('renders nothing without holes', () => {
  expect(render(<Scorecard holes={[]} />).toJSON()).toBeNull();
  expect(render(<Scorecard />).toJSON()).toBeNull();
});

it('shows each hole and selects one when tapped', () => {
  const onSelectHole = jest.fn();
  render(<Scorecard holes={holes} selectedHole={2} onSelectHole={onSelectHole} />);
  for (const h of ['Hole', 'Par', 'Score', '+/-', 'FW', 'GIR', '+2', '-1']) expect(screen.getByText(h)).toBeTruthy();
  expect(screen.getAllByText('✓')).toHaveLength(2);
  fireEvent.press(screen.getByText('6'));
  expect(onSelectHole).toHaveBeenCalledWith(1);
});

it('rows are not tappable without a handler', () => {
  render(<Scorecard holes={holes} />);
  fireEvent.press(screen.getByText('6'));
});
