import { InputAccessoryView, Keyboard, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/** Give a TextInput `inputAccessoryViewID={KEYBOARD_DONE_ID}` to show this bar above its keyboard. */
export const KEYBOARD_DONE_ID = 'keyboard-done';

/**
 * A "Done" bar above the iOS keyboard. The number pad has no return key, so without this
 * there is no way to close it. Render it once anywhere on the screen.
 */
export default function KeyboardDoneBar() {
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={KEYBOARD_DONE_ID}>
      <View style={s.bar}>
        <TouchableOpacity
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          accessibilityLabel="Done"
          hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
        >
          <Text style={s.done}>Done</Text>
        </TouchableOpacity>
      </View>
    </InputAccessoryView>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingVertical: 10,
    backgroundColor: '#F1F3F2', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#C7CCC9',
  },
  done: { fontSize: 17, fontWeight: '700', color: '#2D6A4F' },
});
