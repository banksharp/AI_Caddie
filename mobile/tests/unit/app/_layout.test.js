import { act, render, screen } from '@testing-library/react-native';
import RootLayout from '../../../app/_layout';
import { supabase } from '../../helpers/supabaseMock';

it('wraps the app in the auth and subscription providers', async () => {
  render(<RootLayout />);
  expect(await screen.findByText('slot')).toBeTruthy();
  // Let the providers finish loading the session and the subscription.
  await act(() => new Promise((r) => setTimeout(r, 0)));
  expect(supabase.auth.getSession).toHaveBeenCalled();
  expect(supabase.from).toHaveBeenCalledWith('profiles');
});
