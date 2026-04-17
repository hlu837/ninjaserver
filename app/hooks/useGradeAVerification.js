'use client';

import { useCallback, useState } from 'react';
import { signMessage } from '../lib/crypto/keyManager';

export function useGradeAVerification() {
  const [uiStatus, setUiStatus] = useState('L1 Instance Only');
  const [sessionToken, setSessionToken] = useState('');
  const [verifiedDid, setVerifiedDid] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const verifyGradeA = useCallback(async ({ userId, privateKey, publicKey, did }) => {
    if (isVerifying) return null;

    try {
      setIsVerifying(true);
      setErrorMessage('');
      setUiStatus('VERIFYING...');

      // First, get integrity hash and nonce
      const res1 = await fetch(`/api/grade-a-verify?userId=${userId}&did=${encodeURIComponent(did)}`);
      const data1 = await res1.json();
      if (!res1.ok) {
        setUiStatus(data1?.status || 'L1 Instance Only');
        const msg = data1?.error || 'Failed to get integrity hash';
        setErrorMessage(msg);
        return null;
      }
      const { integrityHash, nonce } = data1;

      // Sign the integrity hash + nonce
      const message = integrityHash + nonce;
      const signature = await signMessage(privateKey, message);

      // Then, verify
      const res2 = await fetch('/api/grade-a-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          did,
          signature,
          nonce,
        }),
      });

      const data2 = await res2.json();

      if (!res2.ok) {
        setUiStatus(data2?.status || 'L1 Instance Only');
        const msg = data2?.error || 'Verification failed';
        setErrorMessage(msg);
        return null;
      }

      setUiStatus(data2.status || 'GRADE A VERIFIED');
      setSessionToken(data2.sessionToken || '');
      setVerifiedDid(did);
      return data2;
    } catch (err) {
      setUiStatus('L1 Instance Only');
      setErrorMessage(err?.message || 'Verification failed');
      return null;
    } finally {
      setIsVerifying(false);
    }
  }, [isVerifying]);

  return {
    uiStatus,
    sessionToken,
    verifiedDid,
    isVerifying,
    errorMessage,
    verifyGradeA,
  };
}

