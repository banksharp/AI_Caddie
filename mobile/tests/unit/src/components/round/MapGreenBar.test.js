import { act, fireEvent, render, screen } from '@testing-library/react-native';
import MapGreenBar from '../../../../../src/components/round/MapGreenBar';

it('explains the green came from the map; "Use this green" saves it, "Pick another" lets you choose', async () => {
  let finish;
  const onSave = jest.fn(() => new Promise((r) => { finish = r; }));
  const onPickAnother = jest.fn();
  render(<MapGreenBar holeNumber={7} onSave={onSave} onPickAnother={onPickAnother} />);
  expect(screen.getByText('Green for hole 7 picked from the map')).toBeTruthy();
  fireEvent.press(screen.getByText('Pick another'));
  expect(onPickAnother).toHaveBeenCalled();
  fireEvent.press(screen.getByText('Use this green'));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Use this green')).toBeNull(); // spinner while saving
  expect(screen.getByText('Pick another')).toBeDisabled();
  await act(async () => finish());
  expect(screen.getByText('Use this green')).toBeTruthy();
});
