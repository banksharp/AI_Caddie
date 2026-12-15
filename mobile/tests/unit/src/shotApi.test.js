import { getShotRecommendation } from '../../../src/shotApi';
import { supabase, functionsError } from '../../helpers/supabaseMock';

describe('getShotRecommendation', () => {
  it('posts the payload and returns the advice', async () => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: { data: { club: 'PW' } }, error: null });
    expect(await getShotRecommendation({ distance_to_pin_yds: 120 })).toEqual({ data: { club: 'PW' } });
    expect(supabase.functions.invoke).toHaveBeenCalledWith('shot-recommendation', { body: { distance_to_pin_yds: 120 } });
  });

  it('server errors carry detail, code and status', async () => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: functionsError(403, { detail: 'Active subscription required', code: 'subscription_required' }) });
    const err = await getShotRecommendation({}).catch((e) => e);
    expect([err.message, err.code, err.status, err.offline]).toEqual(['Active subscription required', 'subscription_required', 403, undefined]);
  });

  it('offline errors get a friendly message and the offline flag', async () => {
    const e = functionsError(undefined, undefined, { name: 'FunctionsFetchError', message: 'Failed to send a request' });
    e.context = undefined;
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: e });
    const err = await getShotRecommendation({}).catch((x) => x);
    expect([err.message, err.offline, err.code, err.status]).toEqual(['No connection. Check your signal and try again.', true, undefined, undefined]);
  });

  it('unreadable body keeps the original message', async () => {
    supabase.functions.invoke.mockResolvedValueOnce({ data: null, error: functionsError(500) });
    const err = await getShotRecommendation({}).catch((x) => x);
    expect([err.message, err.status]).toEqual(['Edge Function returned a non-2xx status code', 500]);
  });
});
