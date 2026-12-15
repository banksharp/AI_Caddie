import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import RoundStart from '../../../../../src/components/round/RoundStart';

jest.mock('../../../../../src/components/round/CoursePicker', () => {
  const { Text, TouchableOpacity, View } = require('react-native');
  return function CoursePicker({ visible, onClose, onStart }) {
    if (!visible) return null;
    return (
      <View>
        <Text>picker open</Text>
        <TouchableOpacity onPress={() => onStart({ courseName: 'GPS', courseId: 1 })}><Text>pick</Text></TouchableOpacity>
        <TouchableOpacity onPress={onClose}><Text>close picker</Text></TouchableOpacity>
      </View>
    );
  };
});

beforeEach(() => jest.spyOn(Alert, 'alert').mockImplementation(() => {}));

it('find a course opens the picker; starting from it closes it', async () => {
  const onStart = jest.fn(async () => {});
  render(<RoundStart onStart={onStart} />);
  fireEvent.press(screen.getByText('Find a course'));
  await act(async () => fireEvent.press(screen.getByText('pick')));
  expect(onStart).toHaveBeenCalledWith({ courseName: 'GPS', courseId: 1 });
  expect(screen.queryByText('picker open')).toBeNull();
  fireEvent.press(screen.getByText('Find a course'));
  fireEvent.press(screen.getByText('close picker'));
  expect(screen.queryByText('picker open')).toBeNull();
});

it('just keep score: needs a name, then starts', async () => {
  let finish;
  const onStart = jest.fn(() => new Promise((r) => { finish = r; }));
  render(<RoundStart onStart={onStart} />);
  fireEvent.press(screen.getByText('Just keep score'));
  fireEvent.press(screen.getByText('Start Round'));
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'Please enter a course name');
  fireEvent.changeText(screen.getByPlaceholderText('Course name'), '  Muni  ');
  fireEvent(screen.getByPlaceholderText('Course name'), 'submitEditing');
  expect(screen.getByText('Starting...')).toBeTruthy();
  await act(async () => finish());
  expect(onStart).toHaveBeenCalledWith({ courseName: 'Muni' });
  expect(screen.queryByPlaceholderText('Course name')).toBeNull();
});

it('start errors are shown and the form stays', async () => {
  render(<RoundStart onStart={async () => { throw new Error('Not authenticated'); }} />);
  fireEvent.press(screen.getByText('Just keep score'));
  fireEvent.changeText(screen.getByPlaceholderText('Course name'), 'Muni');
  await act(async () => fireEvent.press(screen.getByText('Start Round')));
  expect(Alert.alert).toHaveBeenCalledWith('Error', 'Not authenticated');
  expect(screen.getByPlaceholderText('Course name')).toBeTruthy();
  fireEvent.press(screen.getByText('Just keep score'));
  expect(screen.queryByPlaceholderText('Course name')).toBeNull();
});
