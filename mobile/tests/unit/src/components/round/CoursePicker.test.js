import { Alert, Linking } from 'react-native';
import * as Location from 'expo-location';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import CoursePicker from '../../../../../src/components/round/CoursePicker';
import { loadCourseCache } from '../../../../../src/round/roundStore';

jest.mock('../../../../../src/courseApi', () => ({
  ...jest.requireActual('../../../../../src/courseApi'),
  searchCourses: jest.fn(),
  getCourseDetail: jest.fn(),
  getUserPins: jest.fn(),
}));
const courseApi = require('../../../../../src/courseApi');

const COURSES = [
  { id: 1, name: 'Torrey Pines', city: 'La Jolla', region: 'CA', distance_m: 4000, hole_data_status: 'ready' },
  { id: 2, name: 'Balboa', city: null, region: null, distance_m: 30000, hole_data_status: 'partial' },
  { id: 3, name: 'Muni', city: 'San Diego', region: null, distance_m: null, hole_data_status: 'none' },
];
const holes = (loop, n, from = 1) => Array.from({ length: n }, (_, i) => ({ hole_number: from + i, loop_key: loop, par: 4, green: { center: [1, i] } }));

let props;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  props = { visible: true, onClose: jest.fn(), onStart: jest.fn(async () => {}) };
  courseApi.searchCourses.mockResolvedValue({ courses: COURSES, degraded: false });
  courseApi.getCourseDetail.mockResolvedValue({ course: { id: 1, hole_count: 18 }, status: 'ready', holes: holes('', 18), unassigned_greens: [] });
  courseApi.getUserPins.mockResolvedValue([]);
});

async function searchFor(q = 'torrey') {
  fireEvent.changeText(screen.getByPlaceholderText('Search by course name'), q);
  await act(async () => fireEvent(screen.getByPlaceholderText('Search by course name'), 'submitEditing'));
}

async function choose(name = 'Torrey Pines') {
  await searchFor();
  await act(async () => fireEvent.press(screen.getByText(name)));
}

describe('search', () => {
  it('needs 2 letters; lists results with place, distance and data badge', async () => {
    render(<CoursePicker {...props} />);
    await searchFor(' t ');
    expect(Alert.alert).toHaveBeenCalledWith('Search', 'Type at least 2 letters of the course name.');
    await act(async () => fireEvent.press(screen.getByTestId('icon-search').parent));
    await searchFor('  torrey ');
    expect(courseApi.searchCourses).toHaveBeenCalledWith({ query: 'torrey' });
    for (const t of ['La Jolla, CA · 2.5 mi', '19 mi', 'San Diego', 'GPS map', 'Some holes mapped', 'Set greens yourself']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
  });

  it('credits the data and search providers under the results (LocationIQ free plan terms)', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    render(<CoursePicker {...props} />);
    expect(screen.queryByText('Search by LocationIQ.com')).toBeNull();
    await searchFor();
    expect(screen.getByText('Course data © OpenStreetMap contributors')).toBeTruthy();
    fireEvent.press(screen.getByText('Search by LocationIQ.com'));
    expect(open).toHaveBeenCalledWith('https://locationiq.com');
    courseApi.searchCourses.mockResolvedValueOnce({ courses: [], degraded: false });
    await searchFor();
    expect(screen.getByText('Search by LocationIQ.com')).toBeTruthy();
  });

  it('shows a spinner while searching', async () => {
    let resolve;
    courseApi.searchCourses.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    render(<CoursePicker {...props} />);
    fireEvent.changeText(screen.getByPlaceholderText('Search by course name'), 'torrey');
    act(() => { fireEvent(screen.getByPlaceholderText('Search by course name'), 'submitEditing'); });
    expect(screen.getByLabelText('Searching')).toBeTruthy();
    await act(async () => resolve({ courses: [], degraded: false }));
    expect(screen.queryByLabelText('Searching')).toBeNull();
  });

  it('degraded results, no results, and errors', async () => {
    // Busy with nothing saved: one message, not "busy" plus a misleading "No courses found".
    courseApi.searchCourses.mockResolvedValueOnce({ courses: [], degraded: true });
    render(<CoursePicker {...props} />);
    await searchFor();
    expect(screen.getByText('Course search is busy right now. Try again in a minute.')).toBeTruthy();
    expect(screen.queryByText('No courses found. Try another name.')).toBeNull();
    expect(screen.queryByText(/only saved courses are shown/)).toBeNull();
    // Busy with saved courses: they're listed, with a note.
    courseApi.searchCourses.mockResolvedValueOnce({ courses: COURSES, degraded: true });
    await searchFor();
    expect(screen.getByText('Course search is busy right now, so only saved courses are shown.')).toBeTruthy();
    expect(screen.getByText('Torrey Pines')).toBeTruthy();
    // Not busy and nothing found.
    courseApi.searchCourses.mockResolvedValueOnce({ courses: [], degraded: false });
    await searchFor();
    expect(screen.getByText('No courses found. Try another name.')).toBeTruthy();
    expect(screen.queryByText(/busy right now/)).toBeNull();
    courseApi.searchCourses.mockRejectedValueOnce(new Error('Too many searches. Wait a moment and try again.'));
    await searchFor();
    expect(screen.getByText('Too many searches. Wait a moment and try again.')).toBeTruthy();
  });
});

describe('courses near me', () => {
  it('explains before the first permission prompt; "Not now" hides it', async () => {
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    render(<CoursePicker {...props} />);
    await act(async () => fireEvent.press(screen.getByText('Courses near me')));
    expect(screen.getByText('Use your location?')).toBeTruthy();
    fireEvent.press(screen.getByText('Not now'));
    expect(screen.queryByText('Use your location?')).toBeNull();
  });

  it('a failed permission check also explains first; Continue searches near the phone', async () => {
    Location.getForegroundPermissionsAsync.mockRejectedValueOnce(new Error('x'));
    render(<CoursePicker {...props} />);
    await act(async () => fireEvent.press(screen.getByText('Courses near me')));
    await act(async () => fireEvent.press(screen.getByText('Continue')));
    expect(courseApi.searchCourses).toHaveBeenCalledWith({ lat: 32.9, lng: -117.25 });
    expect(screen.getByText('Torrey Pines')).toBeTruthy();
  });

  it('location off: offers Settings', async () => {
    Location.getCurrentPositionAsync.mockRejectedValueOnce(new Error('off'));
    render(<CoursePicker {...props} />);
    Location.getForegroundPermissionsAsync
      .mockResolvedValueOnce({ status: 'granted' })
      .mockResolvedValueOnce({ status: 'granted' })
      .mockResolvedValueOnce({ status: 'denied' });
    await act(async () => fireEvent.press(screen.getByText('Courses near me')));
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    fireEvent.press(screen.getByText('Open Settings'));
    expect(open).toHaveBeenCalled();
  });

  it('no fix for other reasons: suggests searching by name', async () => {
    Location.getCurrentPositionAsync.mockRejectedValueOnce(new Error('timeout'));
    render(<CoursePicker {...props} />);
    Location.getForegroundPermissionsAsync
      .mockResolvedValueOnce({ status: 'granted' })
      .mockResolvedValueOnce({ status: 'granted' })
      .mockRejectedValueOnce(new Error('x'));
    await act(async () => fireEvent.press(screen.getByText('Courses near me')));
    expect(screen.getByText("Couldn't get your location. Try searching by name.")).toBeTruthy();
  });
});

describe('setting up the round', () => {
  it('single course: caches it and starts at the chosen hole', async () => {
    render(<CoursePicker {...props} />);
    await choose();
    expect(screen.getByText('Set up round')).toBeTruthy();
    expect(screen.getByText('Every hole is on the map.')).toBeTruthy();
    expect(screen.queryByText('Which nines?')).toBeNull();
    fireEvent.press(screen.getByText('Hole 10'));
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(props.onStart).toHaveBeenCalledWith({ courseName: 'Torrey Pines', courseId: 1, loopKeys: null, startingHole: 10 });
    expect((await loadCourseCache(1)).detail.status).toBe('ready');
    expect(screen.getByText('Find a course')).toBeTruthy(); // reset to search
  });

  it('a nine-hole course cannot start at 10', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ course: { hole_count: 9 }, status: 'partial', holes: holes('', 9) });
    render(<CoursePicker {...props} />);
    await choose('Balboa');
    expect(screen.getByText('Some holes are mapped. You can tap the green on the others.')).toBeTruthy();
    expect(screen.getByText('Hole 10')).toBeDisabled();
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(props.onStart.mock.calls[0][0]).toMatchObject({ startingHole: 1 });
  });

  it('several nines: first two chosen, toggling keeps at most two in play order', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ status: 'ready', holes: [...holes('a', 9), ...holes('b', 9), ...holes('c', 9)] });
    render(<CoursePicker {...props} />);
    await choose();
    expect(screen.getByText('Which nines?')).toBeTruthy();
    expect(screen.getByText('1. Nine A')).toBeTruthy();
    expect(screen.getByText('2. Nine B')).toBeTruthy();
    fireEvent.press(screen.getByText('Nine C')); // replaces the oldest
    expect(screen.getByText('1. Nine B')).toBeTruthy();
    expect(screen.getByText('2. Nine C')).toBeTruthy();
    fireEvent.press(screen.getByText('1. Nine B'));
    fireEvent.press(screen.getByText('1. Nine C'));
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(Alert.alert).toHaveBeenCalledWith('Choose nines', 'Pick the nine (or two) you are playing.');
    expect(screen.getByText('Hole 10')).toBeTruthy();
    fireEvent.press(screen.getByText('Nine A'));
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(props.onStart).toHaveBeenCalledWith(expect.objectContaining({ loopKeys: ['a'], startingHole: 1 }));
  });

  it('two full courses at one facility: pick exactly one', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ status: 'ready', holes: [...holes('north', 18), ...holes('south', 18)] });
    render(<CoursePicker {...props} />);
    await choose();
    expect(screen.getByText('Which course?')).toBeTruthy();
    fireEvent.press(screen.getByText('South'));
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(props.onStart).toHaveBeenCalledWith(expect.objectContaining({ loopKeys: ['south'] }));
  });

  it('a main course plus a named nine labels the unnamed one "Main"', async () => {
    courseApi.getCourseDetail.mockResolvedValueOnce({ status: 'ready', holes: [...holes('', 9), ...holes('x', 9)] });
    render(<CoursePicker {...props} />);
    await choose();
    expect(screen.getByText('1. Main')).toBeTruthy();
  });

  it('course map errors and pin errors still allow a round (no cache saved)', async () => {
    courseApi.getCourseDetail.mockRejectedValueOnce(new Error('down'));
    courseApi.getUserPins.mockRejectedValueOnce(new Error('rls'));
    render(<CoursePicker {...props} />);
    await choose('Muni');
    expect(screen.getByText('Course map unavailable right now. You can tap each green on the satellite map.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Start Round')));
    expect(props.onStart).toHaveBeenCalledWith({ courseName: 'Muni', courseId: 3, loopKeys: null, startingHole: 1 });
    expect(await loadCourseCache(3)).toBeNull();
  });

  it('other statuses have their own notes; unknown ones fall back', async () => {
    for (const [status, note] of [
      ['none', 'No hole data yet. Tap each green on the satellite map once and it is saved for next time.'],
      ['fetching', 'The map is still loading. It will appear during your round.'],
      ['weird', 'No hole data yet. Tap each green on the satellite map once and it is saved for next time.'],
    ]) {
      courseApi.getCourseDetail.mockResolvedValueOnce({ status, holes: [] });
      const view = render(<CoursePicker {...props} />);
      await choose();
      expect(screen.getByText(note)).toBeTruthy();
      view.unmount();
    }
  });

  it('starting before the map arrives, or going back, ignores the late reply', async () => {
    let resolve;
    const pending = () => new Promise((r) => { resolve = r; });
    courseApi.getCourseDetail.mockImplementationOnce(pending).mockImplementationOnce(pending);
    render(<CoursePicker {...props} />);
    await searchFor();
    act(() => { fireEvent.press(screen.getByText('Torrey Pines')); });
    expect(screen.getByText('Downloading course map… The first time can take up to a minute.')).toBeTruthy();
    fireEvent.press(screen.getByText('Courses'));
    expect(screen.getByText('Find a course')).toBeTruthy();
    await act(async () => resolve({ status: 'ready', holes: holes('', 18) }));
    expect(screen.getByText('Find a course')).toBeTruthy();

    act(() => { fireEvent.press(screen.getByText('Torrey Pines')); });
    await act(async () => fireEvent.press(screen.getByText('Start without waiting')));
    expect(props.onStart).toHaveBeenCalledWith({ courseName: 'Torrey Pines', courseId: 1, loopKeys: null, startingHole: 1 });
    await act(async () => resolve({ status: 'ready', holes: [] }));
  });

  it('start errors are shown and the setup stays open', async () => {
    let finish;
    props.onStart = jest.fn(() => new Promise((_, r) => { finish = r; }));
    render(<CoursePicker {...props} />);
    await choose();
    fireEvent.press(screen.getByText('Start Round'));
    await waitFor(() => expect(screen.getByText('Starting...')).toBeTruthy());
    await act(async () => finish(new Error('Not authenticated')));
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'Not authenticated');
    expect(screen.getByText('Set up round')).toBeTruthy();
  });

  it('Close resets and closes', async () => {
    render(<CoursePicker {...props} />);
    await choose();
    fireEvent.press(screen.getByText('Close'));
    expect(props.onClose).toHaveBeenCalled();
    expect(screen.getByText('Find a course')).toBeTruthy();
  });
});
