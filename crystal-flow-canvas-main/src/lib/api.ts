const API_BASE = (import.meta.env.VITE_API_BASE as string) || 'http://localhost:5000/api';

const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs = 30000): Promise<Response> => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      throw new Error('Request timed out — the server may be waking up. Please try again in a moment.');
    }
    throw err;
  } finally {
    clearTimeout(id);
  }
};

export const sendVerificationEmail = async (email: string): Promise<{ success?: boolean; message?: string; dev_otp?: string; warning?: string }> => {
  const res = await fetchWithTimeout(`${API_BASE}/send-verification-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  }, 60000);
  if (!res.ok) {
    const data = await res.json().catch(() => ({} as any));
    const msg =
      (data && (data.message || data.error || data.detail)) ||
      `Failed to send OTP (${res.status})`;
    throw new Error(msg);
  }

  return res.json();
};

export const verifyEmail = async (email: string, otp: string): Promise<{ success: boolean; message?: string }> => {
  const res = await fetchWithTimeout(`${API_BASE}/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code: otp }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({} as any));
    const msg =
      (data && (data.message || data.error || data.detail)) ||
      `Verification failed (${res.status})`;
    throw new Error(msg);
  }

  return res.json();
};

export const checkIdentityExists = async (email: string): Promise<{ exists: boolean; public_key?: string; created_at?: string; did_document?: any }> => {
  const res = await fetchWithTimeout(`${API_BASE}/check-identity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });

  if (!res.ok) {
    // If endpoint doesn't exist yet, assume user is new
    if (res.status === 404) return { exists: false };
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Check identity failed (${res.status})`);
  }

  return res.json();
};

export const registerIdentity = async (
  email: string,
  publicKey: string,
  force = false
): Promise<{ success: boolean; ninjaId?: string; message?: string; dev_otp?: string }> => {
  // Convert Base64 public key to hex string
  const raw = Uint8Array.from(atob(publicKey), c => c.charCodeAt(0));
  const hexKey = Array.from(raw).map(b => b.toString(16).padStart(2, '0')).join('');
  console.log('DEBUG: Sending Public Key (hex):', hexKey, '| Length:', hexKey.length, 'force:', force);
  const res = await fetchWithTimeout(`${API_BASE}/register-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, public_key: hexKey, force }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Identity registration failed (${res.status})`);
  }

  return res.json();
};

export const getLayer2Challenge = async (email: string, did: string): Promise<{ integrityHash: string; nonce: string }> => {
  const res = await fetchWithTimeout(`${API_BASE}/grade-a-verify?email=${encodeURIComponent(email)}&did=${encodeURIComponent(did)}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({} as any));
    throw new Error(data.error || `Failed to fetch Layer 2 challenge (${res.status})`);
  }

  return res.json();
};

export const verifyLayer2 = async (
  email: string,
  did: string,
  signature: string,
  nonce: string
): Promise<{ status: string; sessionToken?: string }> => {
  const res = await fetchWithTimeout(`${API_BASE}/grade-a-verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, did, signature, nonce }),
  });

  const data = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    const msg = data.error || data.message || `Layer 2 verification failed (${res.status})`;
    throw new Error(msg);
  }

  return data;
};

export const fetchLogs = async (email: string): Promise<{ event: string; detail: string; created_at: string }[]> => {
  const res = await fetchWithTimeout(`${API_BASE}/logs/email/${encodeURIComponent(email)}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    if (res.status === 404) return [];
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Failed to fetch logs (${res.status})`);
  }

  const data = await res.json();
  return data.logs || data || [];
};
