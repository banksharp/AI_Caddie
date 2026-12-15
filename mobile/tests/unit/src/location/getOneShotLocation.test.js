import * as Location from 'expo-location';
import getDefault, { getOneShotLocation } from '../../../../src/location/getOneShotLocation';

it('returns [lat, lng] when permission is granted', async () => {
  expect(await getOneShotLocation()).toEqual([32.9, -117.25]);
  expect(getDefault).toBe(getOneShotLocation);
});

it('asks for permission when undetermined', async () => {
  Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
  Location.requestForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'denied' });
  expect(await getOneShotLocation()).toBeNull();
  expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalled();
});

it('null for bad fixes and errors', async () => {
  Location.getCurrentPositionAsync.mockResolvedValueOnce(null);
  expect(await getOneShotLocation()).toBeNull();
  Location.getCurrentPositionAsync.mockResolvedValueOnce({ coords: { latitude: NaN, longitude: 1 } });
  expect(await getOneShotLocation()).toBeNull();
  Location.getCurrentPositionAsync.mockResolvedValueOnce({ coords: { latitude: 1, longitude: Infinity } });
  expect(await getOneShotLocation()).toBeNull();
  Location.getCurrentPositionAsync.mockRejectedValueOnce(new Error('off'));
  expect(await getOneShotLocation()).toBeNull();
});
