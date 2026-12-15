// expo-router stand-in: navigation calls are recorded, focus effects run like a focused screen.
import { useEffect } from 'react';
import { Text, View } from 'react-native';

export const router = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };
let params = {};

export function reset() {
  router.replace = jest.fn();
  router.push = jest.fn();
  router.back = jest.fn();
  params = {};
}

export function setParams(p) {
  params = p;
}

export const useRouter = () => router;
export const useLocalSearchParams = () => params;

/** Runs the callback while "focused" (mounted) and its cleanup on "blur" (unmount or new callback). */
export function useFocusEffect(cb) {
  useEffect(() => cb(), [cb]);
}

export function Redirect({ href }) {
  return <Text testID="redirect">{typeof href === 'string' ? href : JSON.stringify(href)}</Text>;
}

export function Slot() {
  return <Text>slot</Text>;
}

export function Tabs({ screenOptions, children }) {
  return (
    <View>
      {screenOptions?.headerRight?.()}
      {children}
    </View>
  );
}
Tabs.Screen = function Screen({ name, options }) {
  return (
    <View testID={`tab-${name}`}>
      <Text>{options?.title}</Text>
      {options?.tabBarIcon?.({ color: '#000', size: 20 })}
    </View>
  );
};
