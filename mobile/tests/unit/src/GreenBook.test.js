import { Text } from 'react-native';
import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { useFonts } from 'expo-font';
import { colors, gb, GreenBookBackground, GreenBookInput, useGreenBookFonts } from '../../../src/GreenBook';

jest.mock('expo-font', () => ({ useFonts: jest.fn(() => [true]) }));

it('loads the two faces', () => {
  const { result } = renderHook(() => useGreenBookFonts());
  expect(result.current).toBe(true);
  expect(Object.keys(useFonts.mock.calls[0][0])).toEqual(['BricolageGrotesque_700Bold', 'JetBrainsMono_500Medium']);
});

it('background renders its children', () => {
  render(<GreenBookBackground><Text>inside</Text></GreenBookBackground>);
  expect(screen.getByText('inside')).toBeTruthy();
});

it('input brightens its underline while focused and passes focus events on', () => {
  const onFocus = jest.fn();
  const onBlur = jest.fn();
  render(<GreenBookInput placeholder="Email" onFocus={onFocus} onBlur={onBlur} style={{ marginTop: 1 }} />);
  const input = screen.getByPlaceholderText('Email');
  fireEvent(input, 'focus', { f: 1 });
  expect(input).toHaveStyle({ borderBottomColor: colors.lineFocused, marginTop: 1 });
  fireEvent(input, 'blur', { b: 1 });
  expect(input).toHaveStyle({ borderBottomColor: colors.line });
  expect(onFocus).toHaveBeenCalledWith({ f: 1 });
  expect(onBlur).toHaveBeenCalledWith({ b: 1 });
});

it('focus without handlers is fine', () => {
  render(<GreenBookInput placeholder="Pw" />);
  fireEvent(screen.getByPlaceholderText('Pw'), 'focus');
  fireEvent(screen.getByPlaceholderText('Pw'), 'blur');
  expect(gb.input).toBeTruthy();
});
