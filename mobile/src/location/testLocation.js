import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Test location: a pretend GPS position for trying rounds away from a course.
// Development builds only (__DEV__ is false in App Store builds, so it can never turn on there).
// The GPS hook and "Courses near me" use the chosen spot instead of the phone's location.
const KEY = 'settings:testLocation';

let state = { enabled: false, point: null };
let loaded = false;
let loadPromise = null;
const listeners = new Set();

export function testLocationAvailable() {
  return __DEV__ === true;
}

function validPoint(p) {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? [p[0], p[1]] : null;
}

function notify() {
  listeners.forEach((fn) => fn(state));
}

function load() {
  if (loaded) return Promise.resolve(state);
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(KEY)
      .then((raw) => {
        const saved = JSON.parse(raw);
        state = { enabled: saved?.enabled === true, point: validPoint(saved?.point) };
      })
      .catch(() => {})
      .then(() => {
        loaded = true;
        notify();
        return state;
      });
  }
  return loadPromise;
}

/** Changes Test location ({ enabled?, point? }) for every screen and saves it on the device. */
export async function setTestLocation(patch) {
  await load();
  const next = { ...state, ...patch };
  state = { enabled: next.enabled === true, point: validPoint(next.point) };
  notify();
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Keep the in-memory value; it is saved again with the next change.
  }
}

/** The pretend position, or null when Test location is off (always null in release builds). */
export async function getTestPoint() {
  if (!testLocationAvailable()) return null;
  const s = await load();
  return s.enabled ? s.point : null;
}

/**
 * { available, active, point, setEnabled, setPoint }. `point` is null unless active.
 * All screens using the hook update together.
 */
export function useTestLocation() {
  const [s, setS] = useState(state);

  useEffect(() => {
    listeners.add(setS);
    setS(state);
    load();
    return () => { listeners.delete(setS); };
  }, []);

  const setEnabled = useCallback((value) => setTestLocation({ enabled: !!value }), []);
  const setPoint = useCallback((p) => setTestLocation({ point: p }), []);
  const available = testLocationAvailable();
  const active = available && s.enabled;
  return { available, active, point: active ? s.point : null, setEnabled, setPoint };
}
