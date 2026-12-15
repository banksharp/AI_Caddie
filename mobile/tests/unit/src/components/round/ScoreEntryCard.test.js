import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ScoreEntryCard from '../../../../../src/components/round/ScoreEntryCard';

beforeEach(() => jest.spyOn(Alert, 'alert').mockImplementation(() => {}));

it('new hole: validates strokes, then saves the form', async () => {
  const onSave = jest.fn(async () => {});
  render(<ScoreEntryCard holeNumber={2} defaultPar={5} onSave={onSave} />);
  expect(screen.getByText('Score hole 2')).toBeTruthy();
  const strokes = screen.getByPlaceholderText('Strokes *');
  for (const bad of ['', '0', '4.5', 'abc']) {
    fireEvent.changeText(strokes, bad);
    fireEvent.press(screen.getByText('Save Hole'));
  }
  expect(Alert.alert).toHaveBeenCalledTimes(4);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.changeText(strokes, ' 6 ');
  fireEvent.press(screen.getByText('3'));
  const [fw, gir] = screen.getAllByRole('switch');
  fireEvent(fw, 'valueChange', true);
  fireEvent(gir, 'valueChange', true);
  fireEvent.changeText(screen.getByPlaceholderText('Notes (optional)'), '  windy ');
  await act(async () => fireEvent.press(screen.getByText('Save Hole')));
  expect(onSave).toHaveBeenCalledWith({ hole_number: 2, par: 3, strokes: 6, fairway_hit: true, gir: true, notes: 'windy' });
});

it('editing: shows the saved row (with an unusual par) and blank notes become null', async () => {
  let finish;
  const onSave = jest.fn(() => new Promise((r) => { finish = r; }));
  render(<ScoreEntryCard holeNumber={4} existing={{ par: 6, strokes: 7, fairway_hit: true, gir: false, notes: null }} onSave={onSave} />);
  expect(screen.getByText('Edit hole 4')).toBeTruthy();
  expect(screen.getByText('6')).toBeTruthy();
  expect(screen.getByDisplayValue('7')).toBeTruthy();
  fireEvent.press(screen.getByText('Update Hole'));
  expect(screen.getByText('Saving...')).toBeTruthy();
  await act(async () => finish());
  expect(onSave).toHaveBeenCalledWith({ hole_number: 4, par: 6, strokes: 7, fairway_hit: true, gir: false, notes: null });
});

it('defaults par to 4 and resets when the hole changes', () => {
  const { rerender } = render(<ScoreEntryCard holeNumber={1} existing={{ strokes: 5, notes: 'n' }} onSave={jest.fn()} />);
  expect(screen.getByDisplayValue('n')).toBeTruthy();
  rerender(<ScoreEntryCard holeNumber={2} existing={null} onSave={jest.fn()} />);
  expect(screen.queryByDisplayValue('n')).toBeNull();
  expect(screen.getByPlaceholderText('Strokes *').props.value).toBe('');
});

it('save errors are shown', async () => {
  render(<ScoreEntryCard holeNumber={1} onSave={async () => { throw new Error('No round in progress'); }} />);
  fireEvent.changeText(screen.getByPlaceholderText('Strokes *'), '4');
  await act(async () => fireEvent.press(screen.getByText('Save Hole')));
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'No round in progress');
});

it('both text fields get the Done bar, which closes the keyboard', () => {
  const { Keyboard } = require('react-native');
  const { KEYBOARD_DONE_ID } = require('../../../../../src/components/KeyboardDoneBar');
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  render(<ScoreEntryCard holeNumber={1} onSave={jest.fn()} />);
  expect(screen.getByPlaceholderText('Strokes *').props.inputAccessoryViewID).toBe(KEYBOARD_DONE_ID);
  expect(screen.getByPlaceholderText('Notes (optional)').props.inputAccessoryViewID).toBe(KEYBOARD_DONE_ID);
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(dismiss).toHaveBeenCalled();
});
