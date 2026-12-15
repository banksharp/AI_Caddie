import { act, fireEvent, render, screen } from '@testing-library/react-native';
import TabLayout from '../../../../app/(tabs)/_layout';
import { router } from '../../../helpers/routerMock';

jest.mock('../../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../../src/AuthContext');

it('shows the five tabs with icons', () => {
  useAuth.mockReturnValue({ signOut: jest.fn() });
  render(<TabLayout />);
  for (const t of ['Caddie', 'My Clubs', 'Round', 'History', 'Profile']) expect(screen.getByText(t)).toBeTruthy();
  for (const i of ['golf-outline', 'construct-outline', 'flag-outline', 'time-outline', 'person-outline']) expect(screen.getByTestId(`icon-${i}`)).toBeTruthy();
});

it('the header button signs out and returns to sign-in', async () => {
  const signOut = jest.fn(async () => {});
  useAuth.mockReturnValue({ signOut });
  render(<TabLayout />);
  await act(async () => fireEvent.press(screen.getByLabelText('Sign out')));
  expect(signOut).toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/login');
});
