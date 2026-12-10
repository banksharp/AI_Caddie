import { render, screen } from '@testing-library/react-native';
import YardagePanel from '../../../../../src/components/round/YardagePanel';

const green = { front: 140, center: 150, back: 162 };

it('no green and away messages', () => {
  render(<YardagePanel state="no_green" />);
  expect(screen.getByText('No green on the map for this hole yet.')).toBeTruthy();
  render(<YardagePanel state="away" />);
  expect(screen.getByText('Not at this course')).toBeTruthy();
});

it('ok: numbers, GPS quality and accuracy', () => {
  render(<YardagePanel state="ok" green={green} accuracyYds={4} quality="good" />);
  for (const t of ['140', '150', '162', 'yds to center', 'Good GPS · ±4 yds']) expect(screen.getByText(t)).toBeTruthy();
});

it('ok without quality, accuracy or some numbers', () => {
  render(<YardagePanel state="ok" green={{ center: 99, front: null }} />);
  expect(screen.getByText('99')).toBeTruthy();
  expect(screen.getAllByText('—')).toHaveLength(2);
  expect(screen.getByText('GPS')).toBeTruthy();
});

it('locating and no location hide the numbers', () => {
  render(<YardagePanel state="locating" green={green} />);
  expect(screen.getAllByText('—')).toHaveLength(3);
  expect(screen.getByText('Finding your position…')).toBeTruthy();
  render(<YardagePanel state="no_location" />);
  expect(screen.getByText('Location is off')).toBeTruthy();
});
