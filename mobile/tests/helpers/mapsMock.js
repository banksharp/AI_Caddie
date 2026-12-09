// react-native-maps stand-in: MapView renders its children and exposes the camera methods.
import { forwardRef, useImperativeHandle } from 'react';
import { View } from 'react-native';

export const camera = { animateCamera: jest.fn(), setCamera: jest.fn() };

const MapView = forwardRef(function MapView({ children, onPress, onMapReady, ...props }, ref) {
  useImperativeHandle(ref, () => camera);
  return (
    <View testID="map" onPress={onPress} onMapReady={onMapReady} {...props}>
      {children}
    </View>
  );
});

const shape = (name) => {
  const Shape = (props) => <View testID={`map-${name}`} {...props} />;
  Shape.displayName = name;
  return Shape;
};

export default MapView;
export const Polygon = shape('polygon');
export const Polyline = shape('polyline');
export const Marker = shape('marker');
export const Circle = shape('circle');
