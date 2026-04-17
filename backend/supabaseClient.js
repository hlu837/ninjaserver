import { createClient } from '@supabase/supabase-js';
import { getSecret } from './envSecrets.js';

// Supabase must have a `verification_codes` table with at least:
//   email text primary key,
//   code text not null,
//   created_at timestamp with time zone default now()
const supabaseUrl = getSecret('SUPABASE_URL');
const supabaseServiceRoleKey = getSecret('SUPABASE_SERVICE_ROLE_KEY');

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables or secret files');
}

export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { persistSession: false },
  global: { headers: { 'x-application-name': 'ninja-servers-supabase' } },
});

const VERIFICATION_TABLE = 'verification_codes';
const localVerificationStore = new Map();

export async function upsertVerificationCode(email, code) {
  const result = await supabase
    .from(VERIFICATION_TABLE)
    .upsert({ email, code, created_at: new Date().toISOString() }, { onConflict: ['email'] });

  if (result.error) {
    console.warn('Supabase verification upsert failed:', result.error.message || result.error);
    if (process.env.NODE_ENV !== 'production') {
      localVerificationStore.set(email, { email, code, created_at: new Date().toISOString() });
      return { data: [{ email, code, created_at: new Date().toISOString() }], error: null };
    }
  }

  return result;
}

export async function getVerificationCode(email) {
  const result = await supabase
    .from(VERIFICATION_TABLE)
    .select('email, code, created_at')
    .eq('email', email)
    .single();

  if (result.error) {
    console.warn('Supabase verification fetch failed:', result.error.message || result.error);
    if (process.env.NODE_ENV !== 'production') {
      const cached = localVerificationStore.get(email);
      if (cached) {
        return { data: cached, error: null };
      }
    }
  }

  return result;
}

export async function deleteVerificationCode(email) {
  const result = await supabase
    .from(VERIFICATION_TABLE)
    .delete()
    .eq('email', email);

  if (result.error) {
    console.warn('Supabase verification delete failed:', result.error.message || result.error);
    if (process.env.NODE_ENV !== 'production') {
      localVerificationStore.delete(email);
      return { data: null, error: null };
    }
  }

  localVerificationStore.delete(email);
  return result;
}

export async function upsertProfileIdentity(email, publicKey, did, force = false) {
  const result = await supabase
    .from('profiles')
    .upsert({ email, public_key: publicKey, ninja_id: did, vbm_seal: null, is_verified: false }, { onConflict: ['email'] });

  if (result.error && String(result.error.message || '').includes('is_verified')) {
    return supabase
      .from('profiles')
      .upsert({ email, public_key: publicKey, ninja_id: did, vbm_seal: null }, { onConflict: ['email'] });
  }

  return result;
}

export async function getProfileByEmail(email) {
  return supabase
    .from('profiles')
    .select('email, public_key, ninja_id, vbm_seal')
    .eq('email', email)
    .maybeSingle();
}

export async function getProfileByPublicKey(publicKey) {
  return supabase
    .from('profiles')
    .select('email, public_key, ninja_id, vbm_seal')
    .eq('public_key', publicKey)
    .maybeSingle();
}

export async function getProfileByDid(did) {
  return supabase
    .from('profiles')
    .select('email, public_key, ninja_id, vbm_seal')
    .eq('ninja_id', did)
    .maybeSingle();
}
