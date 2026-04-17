'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabaseClient';
import { useGradeAVerificationContext } from '../context/GradeAVerificationContext';
import { logSecurityEvent } from '../lib/securityLogs';
import { loadKeysFromIndexedDB, generateSovereignIdentity, saveKeysToIndexedDB, importSovereignKey, downloadSovereignIdentityBackup } from '../lib/crypto/keyManager';

function shortEmail(email) {
  if (!email) return '';
  const [name, domain] = String(email).split('@');
  if (!domain) return String(email);
  return `${name.slice(0, 2)}…@${domain}`;
}

export function ProfileIconAuth() {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(null);
  const [hasRegistered, setHasRegistered] = useState(false);
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [zkUserId, setZkUserId] = useState('');
  const [zkPrivateKey, setZkPrivateKey] = useState('');
  const [zkPublicKey, setZkPublicKey] = useState('');
  const [zkMnemonic, setZkMnemonic] = useState('');
  const [keysLoaded, setKeysLoaded] = useState(false);
  const [hasCheckedPinnedKey, setHasCheckedPinnedKey] = useState(false);
  const [recoveryReason, setRecoveryReason] = useState('');
  const router = useRouter();
  const {
    verifyGradeA,
    isVerifying,
    uiStatus,
    sessionToken: gradeASessionToken,
    errorMessage: gradeAError,
  } = useGradeAVerificationContext();

  useEffect(() => {
    let mounted = true;
    const registeredFlag = window.localStorage.getItem('cf_has_registered');
    if (registeredFlag === '1') {
      setHasRegistered(true);
    }

    // Load sovereign keys from IndexedDB
    loadKeysFromIndexedDB().then((keys) => {
      if (!mounted) return;
      if (keys) {
        setZkUserId(keys.did);
        setZkPrivateKey(keys.privateKey);
        setZkPublicKey(keys.publicKey);
        setZkMnemonic(keys.mnemonic || '');
      }
    }).catch((err) => {
      console.error('Failed to load keys:', err);
    }).finally(() => {
      if (mounted) setKeysLoaded(true);
    });

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session || null);
      if (data.session?.user) {
        setHasRegistered(true);
        window.localStorage.setItem('cf_has_registered', '1');
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession || null);
      if (newSession?.user) {
        setHasRegistered(true);
        window.localStorage.setItem('cf_has_registered', '1');
        if (event === 'SIGNED_IN') {
          logSecurityEvent('USER_LOGIN', 'SUCCESS');
        }
      }
    });

    return () => {
      mounted = false;
      sub.subscription?.unsubscribe?.();
    };
  }, []);

  const label = useMemo(() => {
    if (session?.user?.email) return shortEmail(session.user.email);
    return 'Profile';
  }, [session]);

  async function checkPinnedKey(did, accessToken) {
    try {
      const res = await fetch('/api/check-public-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ did }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecoveryReason(data.error || 'Pinned key mismatch');
        return false;
      }
      if (!data.match) {
        setRecoveryReason(data.reason || 'Pinned key mismatch');
        return false;
      }
      return true;
    } catch (err) {
      setRecoveryReason(err?.message || 'Unable to verify pinned key');
      return false;
    }
  }

  useEffect(() => {
    if (!session?.user || !keysLoaded || hasCheckedPinnedKey) return;
    const accessToken = session.access_token;
    if (!accessToken) {
      setRecoveryReason('Missing session token');
      setHasCheckedPinnedKey(true);
      router.push('/recovery');
      return;
    }
    if (!zkUserId) {
      setRecoveryReason('No local identity found in vault');
      setHasCheckedPinnedKey(true);
      router.push('/recovery');
      return;
    }

    checkPinnedKey(zkUserId, accessToken).then((matched) => {
      setHasCheckedPinnedKey(true);
      if (!matched) {
        router.push('/recovery');
      }
    });
  }, [session, keysLoaded, zkUserId, hasCheckedPinnedKey, router]);

  async function sendOtp() {
    setError('');
    setBusy(true);
    try {
      const shouldCreateUser = mode === 'register';
      const { error: signInError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser,
        },
      });

      if (signInError) throw signInError;
      setOtpSent(true);
      await logSecurityEvent('KYC_ACCESS_REQUEST', 'OTP_SENT');
    } catch (e) {
      setError(e?.message || 'Failed to send OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    setError('');
    setBusy(true);
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: 'email',
      });
      if (verifyError) throw verifyError;
      setOpen(false);
      setOtp('');
      setOtpSent(false);
      setHasRegistered(true);
      window.localStorage.setItem('cf_has_registered', '1');

      // Generate sovereign identity if not exists
      if (!zkUserId) {
        try {
          const keys = await generateSovereignIdentity();
          await saveKeysToIndexedDB(keys);
          setZkUserId(keys.did);
          setZkPrivateKey(keys.privateKey);
          setZkPublicKey(keys.publicKey);
          setZkMnemonic(keys.mnemonic);
          downloadSovereignIdentityBackup(keys);

          // Save public key to Supabase
          const { data: sessionData } = await supabase.auth.getSession();
          if (sessionData.session?.user) {
            const accessToken = sessionData.session.access_token;
            await fetch('/api/save-public-key', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({ did: keys.did }),
            });
          }

          await logSecurityEvent('IDENTITY_GENERATION', 'SUCCESS');
        } catch (err) {
          console.error('Failed to generate identity:', err);
          await logSecurityEvent('IDENTITY_GENERATION', 'FAIL');
        }
      }

      await logSecurityEvent('USER_LOGIN', 'SUCCESS');
    } catch (e) {
      setError(e?.message || 'OTP verification failed.');
      await logSecurityEvent('USER_LOGIN', 'FAIL');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const { error: outErr } = await supabase.auth.signOut();
      if (outErr) throw outErr;
      setOpen(false);
    } catch (e) {
      setError(e?.message || 'Sign out failed.');
    } finally {
      setBusy(false);
    }
  }

  async function runGradeAVerification() {
    await logSecurityEvent('L2_SIGNATURE_REQUEST', 'PENDING');
    const result = await verifyGradeA({
      userId: session?.user?.id,
      privateKey: zkPrivateKey,
      publicKey: zkPublicKey,
      did: zkUserId,
    });
    if (result) {
      await logSecurityEvent('L2_SIGNATURE_SUCCESS', 'SUCCESS');
    } else {
      await logSecurityEvent('L2_SIGNATURE_FAIL', 'FAIL');
    }
  }

  return (
    <div style={{ position: 'relative' }}>
      {hasRegistered || session ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Open profile"
          style={{
            width: 40,
            height: 40,
            borderRadius: 999,
            border: '1px solid #ddd',
            background: '#fff',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
            fontWeight: 700,
          }}
          disabled={busy}
          title={label}
        >
          {session?.user?.email ? String(session.user.email)[0]?.toUpperCase() : '👤'}
        </button>
      ) : (
        <div style={{ width: 40, height: 40 }} />
      )}

      {open ? (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 48,
            width: 320,
            border: '1px solid #e5e5e5',
            borderRadius: 12,
            background: '#fff',
            boxShadow: '0 10px 30px rgba(0,0,0,0.10)',
            padding: 12,
            zIndex: 50,
          }}
        >
          {session ? (
            <>
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 700 }}>Signed in</div>
                <div style={{ fontSize: 12, color: '#555' }}>{session.user.email}</div>
              </div>
              <div style={{ border: '1px solid #efefef', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>L2 Bridge</div>
                <label style={{ display: 'block', fontSize: 12, color: '#444' }}>
                  User ID (DID/UUID)
                  <input
                    value={zkUserId}
                    onChange={(e) => setZkUserId(e.target.value)}
                    placeholder="User DID/UUID"
                    style={{ width: '100%', padding: 8, marginTop: 4 }}
                  />
                </label>
                <label style={{ display: 'block', fontSize: 12, color: '#444', marginTop: 8 }}>
                  Dilithium Private Key
                  <input
                    value={zkPrivateKey}
                    onChange={(e) => setZkPrivateKey(e.target.value)}
                    placeholder="hex/base64 private key"
                    style={{ width: '100%', padding: 8, marginTop: 4 }}
                  />
                </label>
                <label style={{ display: 'block', fontSize: 12, color: '#444', marginTop: 8 }}>
                  Dilithium Public Key
                  <input
                    value={zkPublicKey}
                    onChange={(e) => setZkPublicKey(e.target.value)}
                    placeholder="hex/base64 public key"
                    style={{ width: '100%', padding: 8, marginTop: 4 }}
                  />
                </label>
                <button
                  type="button"
                  onClick={runGradeAVerification}
                  disabled={isVerifying || !zkUserId || !zkPrivateKey || !zkPublicKey}
                  style={{ width: '100%', marginTop: 10, padding: '10px 12px', cursor: 'pointer' }}
                >
                  {isVerifying ? 'Verifying...' : 'ZKP for Grade A'}
                </button>
                <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>Status: {uiStatus}</div>
                {gradeASessionToken ? (
                  <div style={{ marginTop: 4, fontSize: 12, color: '#1b7f3d' }}>
                    Session Token: {gradeASessionToken}
                  </div>
                ) : null}
                {gradeAError ? (
                  <div style={{ marginTop: 4, fontSize: 12, color: 'crimson' }}>
                    {gradeAError === 'Grade A Verification Failed' ? 'Security Alert: Verification Failed' : gradeAError}
                  </div>
                ) : null}
              </div>
              <div style={{ marginBottom: 10, padding: 8, background: '#fff3cd', border: '1px solid #ffeaa7', borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#856404', fontWeight: 600 }}>Sovereign Warning</div>
                <div style={{ fontSize: 11, color: '#856404', marginTop: 4 }}>
                  Your identity is stored locally. If you clear your browser data or lose this device, your Grade A status cannot be recovered.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!zkPrivateKey || !zkPublicKey || !zkUserId || !zkMnemonic) return;
                  downloadSovereignIdentityBackup({
                    did: zkUserId,
                    privateKey: zkPrivateKey,
                    publicKey: zkPublicKey,
                    mnemonic: zkMnemonic,
                  });
                }}
                disabled={!zkUserId || !zkMnemonic}
                style={{ width: '48%', padding: '10px 12px', cursor: 'pointer', marginBottom: 8 }}
              >
                Download Backup
              </button>
              <button
                type="button"
                onClick={() => {
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = '.json';
                  input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    try {
                      const text = await file.text();
                      const keys = await importSovereignKey(text);
                      setZkUserId(keys.did);
                      setZkPrivateKey(keys.privateKey);
                      setZkPublicKey(keys.publicKey);
                      alert('Keys imported successfully');
                    } catch (err) {
                      alert('Import failed: ' + err.message);
                    }
                  };
                  input.click();
                }}
                style={{ width: '48%', padding: '10px 12px', cursor: 'pointer', marginBottom: 8 }}
              >
                Import Key
              </button>
              <button
                type="button"
                onClick={signOut}
                disabled={busy}
                style={{ width: '100%', padding: '10px 12px', cursor: 'pointer' }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              {hasRegistered ? (
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setOtpSent(false);
                      setOtp('');
                      setError('');
                    }}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      cursor: 'pointer',
                      borderRadius: 10,
                      border: mode === 'login' ? '2px solid #111' : '1px solid #ddd',
                      background: '#fff',
                      fontWeight: 700,
                    }}
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setOtpSent(false);
                      setOtp('');
                      setError('');
                    }}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      cursor: 'pointer',
                      borderRadius: 10,
                      border: mode === 'register' ? '2px solid #111' : '1px solid #ddd',
                      background: '#fff',
                      fontWeight: 700,
                    }}
                  >
                    Register
                  </button>
                </div>
              ) : (
                <div style={{ marginBottom: 10, fontWeight: 700 }}>Register your profile</div>
              )}

              <label style={{ display: 'block', fontSize: 12, color: '#444' }}>
                Email
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@email.com"
                  style={{ width: '100%', padding: 8, marginTop: 4 }}
                  autoComplete="email"
                />
              </label>

              {!otpSent ? (
                <button
                  type="button"
                  onClick={sendOtp}
                  disabled={busy || !email}
                  style={{ marginTop: 10, width: '100%', padding: '10px 12px', cursor: 'pointer' }}
                >
                  Send OTP
                </button>
              ) : (
                <>
                  <label style={{ display: 'block', fontSize: 12, color: '#444', marginTop: 10 }}>
                    OTP Code
                    <input
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="Enter code"
                      style={{ width: '100%', padding: 8, marginTop: 4 }}
                      inputMode="numeric"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={verifyOtp}
                    disabled={busy || !otp}
                    style={{ marginTop: 10, width: '100%', padding: '10px 12px', cursor: 'pointer' }}
                  >
                    Verify OTP
                  </button>
                </>
              )}

              {error ? (
                <div style={{ marginTop: 10, color: 'crimson', fontSize: 12 }}>{error}</div>
              ) : null}

              <div style={{ marginTop: 10, fontSize: 12, color: '#666' }}>
                Same device stays logged in. A new device will require OTP again.
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

