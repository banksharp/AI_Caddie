import { render, screen } from '@testing-library/react-native';
import Index from '../../../app/index';

jest.mock('../../../src/AuthContext', () => ({ useAuth: jest.fn() }));
const { useAuth } = require('../../../src/AuthContext');

it('spinner while loading', () => {
  useAuth.mockReturnValue({ loading: true });
  render(<Index />);
  expect(screen.queryByTestId('redirect')).toBeNull();
});

it.each([
  [null, '/login'],
  [{ email: 'a@b.c', email_confirmed_at: null }, JSON.stringify({ pathname: '/verify-email', params: { email: 'a@b.c' } })],
  [{ email: 'a@b.c', email_confirmed_at: 't' }, '/(tabs)'],
])('user %j goes to %s', (user, href) => {
  useAuth.mockReturnValue({ loading: false, user });
  render(<Index />);
  expect(screen.getByTestId('redirect')).toHaveTextContent(href);
});
