import { Keyboard } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useKeyboardVisible } from '../../../src/useKeyboardVisible';

it('is true between keyboardWillShow and keyboardWillHide, and stops listening on unmount', () => {
  const handlers = {};
  const removes = [];
  jest.spyOn(Keyboard, 'addListener').mockImplementation((evt, fn) => {
    handlers[evt] = fn;
    const remove = jest.fn();
    removes.push(remove);
    return { remove };
  });
  const { result, unmount } = renderHook(() => useKeyboardVisible());
  expect(result.current).toBe(false);
  act(() => handlers.keyboardWillShow());
  expect(result.current).toBe(true);
  act(() => handlers.keyboardWillHide());
  expect(result.current).toBe(false);
  unmount();
  expect(removes).toHaveLength(2);
  removes.forEach((r) => expect(r).toHaveBeenCalled());
});
