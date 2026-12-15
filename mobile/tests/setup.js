// Native modules have no JS implementation under Jest: replace them with small fakes.
// Tests change behaviour per case through the mocks (e.g. Location.getCurrentPositionAsync.mockResolvedValue).

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('../src/supabase', () => require('./helpers/supabaseMock'));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, BestForNavigation: 6 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32.9, longitude: -117.25, accuracy: 5 } })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
}));

jest.mock('react-native-maps', () => require('./helpers/mapsMock'));

jest.mock('expo-router', () => require('./helpers/routerMock'));

jest.mock('expo-iap', () => require('./helpers/iapMock'));

// The real icon font loads asynchronously (act() warnings); an icon is just its name here.
jest.mock('@expo/vector-icons', () => {
  const { Text } = require('react-native');
  const Ionicons = ({ name }) => <Text testID={`icon-${name}`}>{''}</Text>;
  return { Ionicons };
});

beforeEach(() => {
  require('./helpers/supabaseMock').reset();
  require('./helpers/routerMock').reset();
});
