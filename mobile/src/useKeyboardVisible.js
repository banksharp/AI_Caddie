import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/**
 * True while the keyboard is open. Uses the iOS "will" events so layout can change in step
 * with the keyboard animation (the app is iOS-only; Android does not send them).
 */
export function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardWillShow', () => setVisible(true)),
      Keyboard.addListener('keyboardWillHide', () => setVisible(false)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return visible;
}
