'use client';

import { supabase } from './supabaseClient';

/**
 * Pushes a security event for the currently authenticated user.
 * Never throws to avoid blocking critical auth/verification flows.
 */
export async function logSecurityEvent(type, status) {
  try {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (!userId) return;

    await supabase.from('security_logs').insert([
      {
        user_id: userId,
        event_type: type,
        status,
        timestamp: new Date().toISOString(),
      },
    ]);
  } catch {
    // Intentionally swallow errors for non-blocking telemetry.
  }
}

