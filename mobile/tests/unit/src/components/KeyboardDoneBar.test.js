import { Keyboard, Platform } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import KeyboardDoneBar, { KEYBOARD_DONE_ID } from '../../../../src/components/KeyboardDoneBar';

afterEach(() => jest.restoreAllMocks());

it('iOS: a Done button above the keyboard closes it', () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  render(<KeyboardDoneBar />);
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(typeof KEYBOARD_DONE_ID).toBe('string');
});

it('other platforms: renders nothing (the bar is iOS-only)', () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  try {
    render(<KeyboardDoneBar />);
    expect(screen.queryByText('Done')).toBeNull();
  } finally {
    Platform.OS = os;
  }
});
