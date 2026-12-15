import { createClient } from '@supabase/supabase-js';
import { chunkedSecureStore } from './chunkedSecureStore';

const SUPABASE_URL = 'https://gnfokeidwbmzgykmwluz.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImduZm9rZWlkd2Jtemd5a213bHV6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI2NTAwNzEsImV4cCI6MjA4ODIyNjA3MX0.xX2jHlEYbjs1V62gm8F9ftFeiu3N3pDiqjqxKbh4Y9M';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: chunkedSecureStore, // Keychain, split into pieces under SecureStore's 2 KB limit
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Email links come back as clubsense://auth/callback?code=…, which AuthContext exchanges for
    // a session. The default (implicit) flow sends #access_token=… instead, which the app ignored.
    flowType: 'pkce',
  },
});
