import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowRight, Check, Eye, ArrowUpRight, Copy, ChevronDown, Loader2, Download, Shield, Key, RefreshCw, AlertTriangle, Lock, Clock, LogOut } from 'lucide-react';
import { sendVerificationEmail, verifyEmail, registerIdentity, checkIdentityExists, fetchLogs, getLayer2Challenge, verifyLayer2 } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { createIdentity, generateIdentity, saveIdentityLocally, downloadIdentityKey, recoverIdentityFromPhrase, getStoredIdentity, getDidFromPublicKey, signMessage, type NinjaIdentity } from '@/lib/identity';
import ninjaLogo from '@/assets/ninja-splash-logo.png';

type Step = 'email' | 'generating' | 'identity' | 'recover' | 'profile';
type EmailFormat = 'ninjaFirst' | 'ninjaLast';

const RECOVERY_PHRASE_SAVED_KEY = 'ninja_phrase_saved';
const EXPLICIT_LOGOUT_KEY = 'ninja_explicit_logout';

const getRecoveryPhraseSavedState = () =>
  typeof window !== 'undefined' && localStorage.getItem(RECOVERY_PHRASE_SAVED_KEY) === 'true';

const generateSessionId = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const segments = [4, 4, 4];
  return segments.map(len =>
    Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  ).join('-');
};

const getOrCreateSessionId = (): string => {
  const stored = localStorage.getItem('ninja_session_id');
  if (stored) return stored;
  const newId = generateSessionId();
  localStorage.setItem('ninja_session_id', newId);
  return newId;
};

const clearSessionData = () => {
  localStorage.removeItem('ninja_session_id');
  localStorage.removeItem('ninja_email');
};

const clearAllIdentityData = () => {
  clearSessionData();
  localStorage.removeItem('ninja_did');
  localStorage.removeItem('ninja_public_key');
  localStorage.removeItem('ninja_secret_key');
  localStorage.removeItem('ninja_recovery_phrase');
  localStorage.removeItem('ninja_joined_at');
  localStorage.removeItem(RECOVERY_PHRASE_SAVED_KEY);
  localStorage.removeItem('ninja_seed_phrase');
  localStorage.removeItem('ninja_private_key');
};

const generateMockActivity = () => [
  { action: 'Page View', target: '/home', time: '0s ago' },
  { action: 'Scroll', target: 'Hero Section', time: '3s ago' },
  { action: 'Click', target: 'GET STARTED', time: '8s ago' },
  { action: 'Domain Interest', target: 'hosting.ninja', time: '12s ago' },
  { action: 'Hover', target: 'Pricing Card', time: '18s ago' },
];

// Removed mock generateImmutableLog — now fetched from backend

interface VisitorProfileFlowProps {
  isOpen: boolean;
  onClose: () => void;
}

const VisitorProfileFlow = ({ isOpen, onClose }: VisitorProfileFlowProps) => {
  const [step, setStep] = useState<Step>(() => {
    if (typeof window === 'undefined') return 'email';
    const storedEmail = localStorage.getItem('ninja_email');
    const storedDid = localStorage.getItem('ninja_did');
    const storedIdentity = getStoredIdentity();
    if (storedDid && !storedIdentity) {
      return 'recover';
    }
    return storedEmail && storedDid ? 'profile' : 'email';
  });
  const [emailFormat, setEmailFormat] = useState<EmailFormat>('ninjaFirst');
  const [emailPrefix, setEmailPrefix] = useState(() => {
    if (typeof window === 'undefined') return '';
    const storedEmail = localStorage.getItem('ninja_email');
    return storedEmail ? storedEmail.replace(/@gmail\.com$/, '') : '';
  });
  const [otp, setOtp] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [requireRecoveryAfterOtp, setRequireRecoveryAfterOtp] = useState(false);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [sessionId] = useState(getOrCreateSessionId);
  const [joinedDate, setJoinedDate] = useState<string | null>(null);
  const [showRecords, setShowRecords] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedNinjaId, setCopiedNinjaId] = useState(false);
  const [copiedPhrase, setCopiedPhrase] = useState(false);
  const [formatDropdown, setFormatDropdown] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isLayer2Verifying, setIsLayer2Verifying] = useState(false);
  const [layer2Status, setLayer2Status] = useState<string>('');
  const [layer2Error, setLayer2Error] = useState<string>('');
  const [layer2DevOtp, setLayer2DevOtp] = useState<string>('');
  const [layer2Otp, setLayer2Otp] = useState('');
  const [isLayer2OtpMode, setIsLayer2OtpMode] = useState(false);
  const [isLayer2Verified, setIsLayer2Verified] = useState(() =>
    typeof window !== 'undefined' && localStorage.getItem('ninja_verified') === 'true'
  );
  const [identity, setIdentity] = useState<NinjaIdentity | null>(null);
  const [generatingProgress, setGeneratingProgress] = useState(0);
  const [recoveryWords, setRecoveryWords] = useState<string[]>(Array(12).fill(''));
  const [isRecovering, setIsRecovering] = useState(false);
  const [seedSaved, setSeedSaved] = useState(false);
  const [identityState, setIdentityState] = useState<'new' | 'saved' | 'recovered' | null>(null);
  const [immutableLog, setImmutableLog] = useState<{ event: string; detail: string; time: string; type: 'success' | 'info' }[]>([]);
  // Overwrite warning modal state
  const [showOverwriteWarning, setShowOverwriteWarning] = useState(false);
  const [overwriteConfirmText, setOverwriteConfirmText] = useState('');
  const { toast } = useToast();

  // ═══ AUTO-RESUME: Skip to profile if identity exists in localStorage ═══
  const [isVerifyingSession, setIsVerifyingSession] = useState(false);

  const persistSeedSavedState = useCallback((saved: boolean) => {
    setSeedSaved(saved);
    localStorage.setItem(RECOVERY_PHRASE_SAVED_KEY, saved ? 'true' : 'false');
  }, []);

  const loadStoredIdentity = useCallback(() => {
    const storedIdentity = getStoredIdentity();
    if (!storedIdentity) return null;

    const storedDid = getDidFromPublicKey(storedIdentity.publicKey);
    localStorage.setItem('ninja_did', storedDid);
    setIdentity(storedIdentity);
    setSeedSaved(getRecoveryPhraseSavedState());
    setIdentityState('saved');
    setOtpRequested(false);

    return { storedIdentity, storedDid };
  }, []);

  const resetUiState = useCallback(() => {
    setStep('email');
    setEmailPrefix('');
    setOtp('');
    setOtpRequested(false);
    setRequireRecoveryAfterOtp(false);
    setAgreedToPrivacy(false);
    setShowRecords(false);
    setIdentity(null);
    setGeneratingProgress(0);
    setRecoveryWords(Array(12).fill(''));
    setIsRecovering(false);
    setSeedSaved(false);
    setIdentityState(null);
    setShowOverwriteWarning(false);
    setOverwriteConfirmText('');
    setJoinedDate(null);
    setImmutableLog([]);
  }, []);

  const handleLogout = useCallback(() => {
    clearSessionData();
    resetUiState();
    // Mark that this was an explicit logout - require full re-auth next time
    localStorage.setItem(EXPLICIT_LOGOUT_KEY, 'true');
  }, [resetUiState]);

  const handleResetIdentity = useCallback(() => {
    clearAllIdentityData();
    resetUiState();
    // Mark that this was an explicit logout - require full re-auth next time
    localStorage.setItem(EXPLICIT_LOGOUT_KEY, 'true');
  }, [resetUiState]);

  useEffect(() => {
    loadStoredIdentity();
  }, [loadStoredIdentity]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsLayer2Verified(localStorage.getItem('ninja_verified') === 'true');
    }
  }, [isOpen]);

  // On modal open: check localStorage for existing identity → auto-resume
  useEffect(() => {
    if (!isOpen) return;

    // Check if user explicitly logged out - if so, clear the flag and force fresh start
    const explicitLogout = localStorage.getItem(EXPLICIT_LOGOUT_KEY);
    if (explicitLogout) {
      localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
      setRequireRecoveryAfterOtp(true);
      console.log('Explicit logout detected - requiring fresh authentication and recovery after OTP');
      setStep('email');
      return;
    }

    const restoredIdentity = loadStoredIdentity();
    const storedDidLocal =
      localStorage.getItem('ninja_did') ||
      (restoredIdentity ? getDidFromPublicKey(restoredIdentity.publicKey) : null);
    const storedEmail = localStorage.getItem('ninja_email');
    const storedJoined = localStorage.getItem('ninja_joined_at');
    const storedSession = localStorage.getItem('ninja_session_id');

    if (storedEmail) {
      const prefix = storedEmail.replace(/@gmail\.com$/, '');
      setEmailPrefix(prefix);
      if (storedJoined) setJoinedDate(new Date(storedJoined).toLocaleDateString());
    }

    if (storedDidLocal) {
      if (!restoredIdentity) {
        setStep('recover');
      } else {
        setStep('profile');
      }

      if (storedEmail && storedSession) {
        setIsVerifyingSession(true);
        checkIdentityExists(storedEmail)
          .then((result) => {
            if (result.exists && result.public_key) {
              const backendDid = `did:ninja:${result.public_key}`;
              if (backendDid !== storedDidLocal) {
                console.warn('DID mismatch: local vs backend. Keeping local session.');
                return;
              }
              if (result.created_at) {
                localStorage.setItem('ninja_joined_at', result.created_at);
                setJoinedDate(new Date(result.created_at).toLocaleDateString());
              }
            } else if (!result.exists) {
              console.warn('No backend identity found. Resuming local identity without clearing keys.');
            }
          })
          .catch((err) => {
            console.warn('Session verification failed (network issue). Resuming from cache:', err.message);
          })
          .finally(() => setIsVerifyingSession(false));
      }
    } else {
      setStep('email');
    }
  }, [isOpen, loadStoredIdentity]);

  // On modal close: reset UI state but do NOT clear identity/session
  useEffect(() => {
    if (!isOpen) {
      setTimeout(() => {
        setStep('email');
        setOtp('');
        setOtpRequested(false);
        setRequireRecoveryAfterOtp(false);
        setAgreedToPrivacy(false);
        setShowRecords(false);
        setIdentity(null);
        setGeneratingProgress(0);
        setRecoveryWords(Array(12).fill(''));
        setIsRecovering(false);
        setSeedSaved(false);
        setShowOverwriteWarning(false);
        setOverwriteConfirmText('');
      }, 300);
    }
  }, [isOpen]);

  const handleRequestOtp = async () => {
    if (emailPrefix.trim().length < 3 || isSendingOtp) return;
    setIsSendingOtp(true);
    try {
      const result = await sendVerificationEmail(fullEmail);
      setOtpRequested(true);
      toast({ title: 'OTP Sent', description: `Verification process started for ${fullEmail}` });
      if (result.dev_otp) {
        console.debug('Dev OTP fallback:', result.dev_otp);
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to send OTP', variant: 'destructive' });
    } finally {
      setIsSendingOtp(false);
    }
  };

  // Helper: generate identity and store DID
  const generateAndStoreIdentity = async (forceUpdate = false) => {
    setStep('generating');
    setGeneratingProgress(0);

    const progressInterval = setInterval(() => {
      setGeneratingProgress(prev => {
        if (prev >= 90) { clearInterval(progressInterval); return 90; }
        return prev + Math.random() * 15;
      });
    }, 200);

    const newIdentity = generateIdentity();
    saveIdentityLocally(newIdentity);
    localStorage.setItem(RECOVERY_PHRASE_SAVED_KEY, 'false');
    setSeedSaved(false);
    setIdentityState('new');

    // Store DID document identifier in localStorage
    const didIdentifier = getDidFromPublicKey(newIdentity.publicKey);
    localStorage.setItem('ninja_did', didIdentifier);

    let backendSyncFailed = false;
    let backendConflict = false;
    try {
      await registerIdentity(fullEmail, newIdentity.publicKey, forceUpdate);
    } catch (err: any) {
      backendSyncFailed = true;
      const message = err.message || 'Failed to sync identity with backend';
      backendConflict = /already registered/i.test(message);
      console.warn('Backend sync failed (non-critical):', message);
      toast({ title: 'Identity registration issue', description: message, variant: 'destructive' });
    }

    clearInterval(progressInterval);
    setGeneratingProgress(100);
    setIdentity(newIdentity);

    if (backendConflict && !forceUpdate) {
      // If the email is already registered under a different identity, force recovery.
      setTimeout(() => setStep('recover'), 800);
      return;
    }

    setTimeout(() => setStep('identity'), 800);
  };

  const handleSubmit = async () => {
    if (!agreedToPrivacy || otp.length < 4 || isVerifying) return;
    setIsVerifying(true);
    try {
      await verifyEmail(fullEmail, otp);
      toast({ title: 'Verified', description: 'Email verified successfully!' });
      // Persist email for auto-resume
      localStorage.setItem('ninja_email', fullEmail);
      localStorage.setItem('ninja_session_id', sessionId);
      // Clear any explicit logout flag since user just authenticated
      localStorage.removeItem(EXPLICIT_LOGOUT_KEY);

      if (requireRecoveryAfterOtp) {
        setRequireRecoveryAfterOtp(false);
        toast({
          title: 'Recovery Required',
          description: 'Session was disconnected. Please recover your 12-word phrase to restore access.',
        });
        setStep('recover');
        return;
      }

      const storedLocally = getStoredIdentity();
      let userExists = false;
      let backendPublicKey: string | undefined;
      let backendCreatedAt: string | undefined;
      let backendDidDocument: any;
      try {
        const result = await checkIdentityExists(fullEmail);
        userExists = result.exists;
        backendPublicKey = result.public_key;
        backendCreatedAt = result.created_at;
        backendDidDocument = result.did_document;

        // Persist join date from backend
        if (backendCreatedAt) {
          localStorage.setItem('ninja_joined_at', backendCreatedAt);
          setJoinedDate(new Date(backendCreatedAt).toLocaleDateString());
        }
      } catch (err) {
        console.warn('Could not check identity existence:', err);
      }

      if (userExists && !storedLocally) {
        // User already exists in backend. Do not create a new DID.
        if (backendDidDocument && backendDidDocument.publicKey && backendDidDocument.secretKey) {
          const backendIdentity = createIdentity(
            backendDidDocument.publicKey,
            backendDidDocument.secretKey,
            backendDidDocument.recoveryPhrase || ''
          );
          saveIdentityLocally(backendIdentity);
          localStorage.setItem('ninja_did', getDidFromPublicKey(backendIdentity.publicKey));
          setIdentity(backendIdentity);
          setSeedSaved(true);
          setIdentityState('saved');
          setStep('profile');
          return;
        }

        if (backendPublicKey) {
          localStorage.setItem('ninja_did', `did:ninja:${backendPublicKey}`);
        }

        toast({
          title: 'Existing Identity Found',
          description: 'This email already has a registered DID. Please recover your original phrase to restore full access.',
        });
        setStep('recover');
        return;
      }

      if (storedLocally) {
        const storedDid = getDidFromPublicKey(storedLocally.publicKey);
        localStorage.setItem('ninja_did', storedDid);
        setIdentity(storedLocally);
        setSeedSaved(getRecoveryPhraseSavedState());
        setIdentityState('saved');

        if (backendPublicKey && `did:ninja:${backendPublicKey}` !== storedDid) {
          toast({
            title: 'Identity Mismatch',
            description: 'Your saved identity does not match the server record. Please recover your original phrase to continue.',
            variant: 'destructive'
          });
          setStep('recover');
          return;
        }

        if (!userExists) {
          try {
            await registerIdentity(fullEmail, storedLocally.publicKey);
          } catch (err: any) {
            console.warn('Backend sync failed for stored identity:', err.message);
          }
        }

        setStep('profile');
      } else {
        await generateAndStoreIdentity();
      }
    } catch (err: any) {
      toast({ title: 'Verification Failed', description: err.message || 'Invalid OTP', variant: 'destructive' });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRecover = () => {
    const phrase = recoveryWords.join(' ').trim();
    if (recoveryWords.some(w => !w.trim())) {
      toast({ title: 'Incomplete', description: 'Please fill in all 12 words', variant: 'destructive' });
      return;
    }
    setIsRecovering(true);
    const recovered = recoverIdentityFromPhrase(phrase);
    if (!recovered) {
      toast({ title: 'Invalid Phrase', description: 'One or more words are not recognized. Please check your recovery phrase.', variant: 'destructive' });
      setIsRecovering(false);
      return;
    }
    saveIdentityLocally(recovered);
    persistSeedSavedState(true);
    setIdentity(recovered);
    setIdentityState('recovered');
    toast({ title: 'Identity Recovered', description: 'Your Ninja ID has been restored!' });
    // Clear any explicit logout flag since user just authenticated
    localStorage.removeItem(EXPLICIT_LOGOUT_KEY);
    setIsRecovering(false);
    setStep('profile');
  };

  const handleOverwriteConfirm = async () => {
    if (overwriteConfirmText !== 'OVERWRITE') return;
    setShowOverwriteWarning(false);
    setOverwriteConfirmText('');
    await generateAndStoreIdentity(true);
  };

  const fullEmail = `${emailPrefix}@gmail.com`;
  const displayLabel = emailFormat === 'ninjaFirst' ? 'UserNinja@' : 'User@Ninja';

  const copySessionId = () => {
    navigator.clipboard.writeText(sessionId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLayer2OtpSubmit = async () => {
    const storedEmail = localStorage.getItem('ninja_email') || (emailPrefix ? `${emailPrefix}@gmail.com` : '');

    if (!storedEmail || !layer2Otp) {
      setLayer2Error('Email and OTP code are required');
      return;
    }

    setLayer2Status('');
    setLayer2Error('');
    setIsLayer2Verifying(true);

    try {
      await verifyEmail(storedEmail, layer2Otp);
      setLayer2Status('Email verified successfully. Access granted.');
      setIsLayer2OtpMode(false);
      setIsLayer2Verified(true);
      localStorage.setItem('ninja_verified', 'true');
      toast({ title: 'Verification Complete', description: 'Your identity is now verified. Access granted.' });
      setTimeout(() => onClose(), 800);
    } catch (err: any) {
      setLayer2Error(err.message || 'Verification failed');
      toast({ title: 'Verification Failed', description: err.message || 'Invalid code or expired.', variant: 'destructive' });
    } finally {
      setIsLayer2Verifying(false);
    }
  };

  const handleLayer2Verify = async () => {
    const storedIdentity = identity || getStoredIdentity();
    const storedEmail = localStorage.getItem('ninja_email') || (emailPrefix ? `${emailPrefix}@gmail.com` : '');
    const storedDid =
      localStorage.getItem('ninja_did') ||
      (storedIdentity ? getDidFromPublicKey(storedIdentity.publicKey) : '');

    console.debug('Layer2 click', { storedEmail, storedDid, hasIdentity: !!storedIdentity });

    if (!storedEmail || !storedDid || !storedIdentity) {
      const missing = !storedEmail ? 'email' : !storedDid ? 'DID' : 'identity';
      setLayer2Error(`Missing ${missing}. Complete profile setup or recover your phrase.`);
      toast({ title: 'Layer 2 unavailable', description: `Missing ${missing}. Complete profile setup or recover your phrase.`, variant: 'destructive' });
      return;
    }

    if (isLayer2Verifying) {
      return;
    }

    setLayer2Status('');
    setLayer2Error('');
    setIsLayer2Verifying(true);

    try {
      const result = await registerIdentity(storedEmail, storedIdentity.publicKey);
      setIsLayer2OtpMode(true);
      setLayer2DevOtp(result.dev_otp || '');
      const emailStatus = result.dev_otp
        ? `Verification code generated for local dev. Use ${result.dev_otp}.`
        : 'Verification email sent. Enter the code below.';
      setLayer2Status(emailStatus);
      toast({ title: 'Verification Email Sent', description: result.dev_otp ? `Dev OTP: ${result.dev_otp}` : 'Check your email for the verification code.' });
    } catch (err: any) {
      setLayer2Error(err.message || 'Failed to send verification email');
      toast({ title: 'Layer 2 Failed', description: err.message || 'Unable to send verification email.', variant: 'destructive' });
    } finally {
      setIsLayer2Verifying(false);
    }
  };

  const activity = generateMockActivity();

  // Fetch real logs when reaching profile step — use stored email if emailPrefix is from auto-resume
  const storedEmail = localStorage.getItem('ninja_email');
  const resolvedEmail = storedEmail || (emailPrefix ? fullEmail : '');
  useEffect(() => {
    if (step === 'profile' && resolvedEmail) {
      const loadLogs = async () => {
        try {
          const logs = await fetchLogs(resolvedEmail);
          const formatted = logs.map((log) => {
            const ago = Math.round((Date.now() - new Date(log.created_at).getTime()) / 1000);
            const time = ago < 60 ? `${ago}s ago` : ago < 3600 ? `${Math.round(ago / 60)}m ago` : `${Math.round(ago / 3600)}h ago`;
            const type: 'success' | 'info' = log.event.includes('REGISTERED') || log.event.includes('VERIFIED') ? 'success' : 'info';
            return { event: log.event, detail: log.detail || '', time, type };
          });
          setImmutableLog(formatted.length > 0 ? formatted : [
            { event: 'No logs yet', detail: 'Activity will appear here', time: 'now', type: 'info' as const },
          ]);
        } catch {
          setImmutableLog([{ event: 'Log fetch failed', detail: 'Server may be waking up', time: 'now', type: 'info' as const }]);
        }
      };
      loadLogs();
    }
  }, [step, resolvedEmail]);

  const purple = {
    card: 'rgba(25, 15, 45, 0.65)',
    cardBorder: 'rgba(120, 80, 180, 0.25)',
    inputBg: 'rgba(255, 255, 255, 0.08)',
    inputBorder: 'rgba(140, 100, 200, 0.3)',
    submitGradient: 'linear-gradient(135deg, rgba(140, 100, 200, 0.4), rgba(180, 140, 220, 0.25))',
    submitText: 'rgba(210, 190, 240, 0.9)',
    glowPurple: 'rgba(130, 80, 200, 0.15)',
    textPrimary: 'rgba(240, 235, 250, 0.95)',
    textSecondary: 'rgba(180, 160, 210, 0.7)',
    textMuted: 'rgba(140, 120, 170, 0.5)',
    accent: 'hsl(var(--primary))',
  };

  const storedDid = identity ? getDidFromPublicKey(identity.publicKey) : (typeof window !== 'undefined' ? localStorage.getItem('ninja_did') : null);
  const identityStatusLabel = identityState === 'saved' ? 'Saved' : identityState === 'recovered' ? 'Recovered' : 'Verified';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[200] flex items-center justify-center p-4"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{
               background: 'radial-gradient(ellipse at 50% 30%, rgba(60, 20, 100, 0.5), rgba(5, 7, 12, 0.7))',
               backdropFilter: 'blur(6px)',
            }}
          />

          {/* ═══ OVERWRITE WARNING MODAL ═══ */}
          <AnimatePresence>
            {showOverwriteWarning && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[300] flex items-center justify-center p-4"
              >
                <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowOverwriteWarning(false)} />
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="relative w-full max-w-[380px] rounded-2xl overflow-hidden"
                  style={{
                    background: 'rgba(40, 10, 15, 0.95)',
                    border: '1px solid rgba(255, 60, 60, 0.4)',
                    boxShadow: '0 0 80px rgba(255, 40, 40, 0.15), 0 25px 60px rgba(0, 0, 0, 0.7)',
                    backdropFilter: 'blur(40px)',
                  }}
                >
                  {/* Red top glow */}
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 h-px w-2/3"
                    style={{ background: 'linear-gradient(90deg, transparent, rgba(255, 60, 60, 0.6), transparent)' }}
                  />
                  <div className="p-6">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-10 h-10 rounded-full flex items-center justify-center"
                        style={{ background: 'rgba(255, 60, 60, 0.15)', border: '1px solid rgba(255, 60, 60, 0.3)' }}
                      >
                        <AlertTriangle className="w-5 h-5" style={{ color: 'rgba(255, 80, 80, 0.95)' }} />
                      </div>
                      <h3 className="font-orbitron text-xs tracking-[0.15em] font-bold" style={{ color: 'rgba(255, 100, 100, 0.95)' }}>
                        CRITICAL WARNING
                      </h3>
                    </div>

                    <p className="text-xs leading-relaxed mb-5" style={{ color: 'rgba(255, 180, 180, 0.85)' }}>
                      Generating a new identity will <strong style={{ color: 'rgba(255, 100, 100, 1)' }}>permanently disconnect</strong> this email from your previous DID. All associated assets will be <strong style={{ color: 'rgba(255, 100, 100, 1)' }}>LOST</strong> without your 12-word seed.
                    </p>

                    <div className="rounded-lg p-3 mb-4" style={{ background: 'rgba(0, 0, 0, 0.4)', border: '1px solid rgba(255, 60, 60, 0.2)' }}>
                      <p className="text-[10px] mb-2 font-semibold tracking-wider" style={{ color: 'rgba(255, 120, 120, 0.8)' }}>
                        Type OVERWRITE to confirm
                      </p>
                      <input
                        type="text"
                        value={overwriteConfirmText}
                        onChange={e => setOverwriteConfirmText(e.target.value.toUpperCase())}
                        placeholder="OVERWRITE"
                        className="w-full rounded-md px-3 py-2.5 text-sm font-mono tracking-[0.3em] text-center focus:outline-none"
                        style={{
                          background: 'rgba(0, 0, 0, 0.5)',
                          border: `1px solid ${overwriteConfirmText === 'OVERWRITE' ? 'rgba(255, 60, 60, 0.6)' : 'rgba(255, 60, 60, 0.15)'}`,
                          color: 'rgba(255, 120, 120, 0.95)',
                          caretColor: 'rgba(255, 80, 80, 0.9)',
                        }}
                      />
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => { setShowOverwriteWarning(false); setOverwriteConfirmText(''); }}
                        className="flex-1 py-2.5 rounded-xl text-xs font-semibold transition-all"
                        style={{
                          background: 'rgba(255, 255, 255, 0.06)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          color: 'rgba(255, 200, 200, 0.7)',
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleOverwriteConfirm}
                        disabled={overwriteConfirmText !== 'OVERWRITE'}
                        className="flex-1 py-2.5 rounded-xl text-xs font-bold tracking-wider transition-all disabled:opacity-20 disabled:cursor-not-allowed"
                        style={{
                          background: overwriteConfirmText === 'OVERWRITE' ? 'rgba(200, 40, 40, 0.6)' : 'rgba(200, 40, 40, 0.2)',
                          border: '1px solid rgba(255, 60, 60, 0.4)',
                          color: 'rgba(255, 200, 200, 0.95)',
                        }}
                      >
                        DESTROY & REGENERATE
                      </button>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 40 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 40 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-[420px] rounded-2xl overflow-hidden max-h-[90vh] overflow-y-auto"
            style={{
              background: purple.card,
              border: `1px solid ${purple.cardBorder}`,
              boxShadow: `
                0 0 100px rgba(100, 50, 180, 0.12),
                0 25px 60px rgba(0, 0, 0, 0.6),
                inset 0 1px 0 rgba(255, 255, 255, 0.05)
              `,
              backdropFilter: 'blur(40px)',
            }}
          >
            {/* Top glow accent */}
            <div
              className="absolute top-0 left-1/2 -translate-x-1/2 h-px w-2/3"
              style={{ background: 'linear-gradient(90deg, transparent, rgba(140, 100, 220, 0.4), transparent)' }}
            />

            {/* Close button */}
            <button
              onClick={onClose}
              className="absolute top-4 left-4 z-10 p-2 rounded-full transition-all duration-300 hover:rotate-90"
              style={{
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(140, 100, 200, 0.15)',
              }}
            >
              <X className="w-4 h-4" style={{ color: purple.textSecondary }} />
            </button>

            {/* Content */}
            <div className="p-6 sm:p-8">
              <AnimatePresence mode="wait">
                {/* ───── SESSION VERIFICATION LOADING ───── */}
                {isVerifyingSession && step === 'email' && (
                  <motion.div
                    key="verifying"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center justify-center py-20 gap-4"
                  >
                    <Loader2 className="w-8 h-8 animate-spin" style={{ color: purple.accent }} />
                    <p className="text-xs font-semibold tracking-wider" style={{ color: purple.textSecondary }}>
                      VERIFYING SESSION...
                    </p>
                  </motion.div>
                )}
                {/* ───── EMAIL + OTP STEP ───── */}
                {step === 'email' && !isVerifyingSession && (
                  <motion.div
                    key="email"
                    initial={{ opacity: 0, x: 30 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ duration: 0.3 }}
                  >
                    {/* Header — top right */}
                    <div className="flex items-start justify-end mb-1">
                      <div className="flex flex-col items-end">
                        <h2 
                          className="font-orbitron text-sm tracking-[0.2em] font-bold"
                          style={{ color: purple.textPrimary }}
                        >
                          NINJASERVERS
                        </h2>
                        <div className="flex items-center gap-1.5 mt-1.5">
                          <span
                            className="text-[11px] font-semibold rounded px-2 py-0.5"
                            style={{
                              color: purple.accent,
                              border: `1px solid hsl(var(--primary) / 0.3)`,
                              background: 'hsl(var(--primary) / 0.08)',
                            }}
                          >
                            Network
                          </span>
                          <div className="w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 text-white" />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Glass form card */}
                    <div
                      className="rounded-2xl p-5 sm:p-6 mt-4"
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        backdropFilter: 'blur(24px)',
                        WebkitBackdropFilter: 'blur(24px)',
                        border: '1px solid rgba(180, 140, 240, 0.2)',
                        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 0 40px rgba(140, 100, 220, 0.05), 0 8px 32px rgba(0, 0, 0, 0.3)',
                      }}
                    >
                    {/* Logo — hexagon style matching background */}
                    <div className="flex justify-center my-10">
                      <div className="relative">
                        <svg
                          width="96"
                          height="96"
                          viewBox="0 0 100 100"
                          className="drop-shadow-lg"
                        >
                          <defs>
                            <linearGradient id="hexLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="hsl(182, 100%, 62%)" stopOpacity="0.6" />
                              <stop offset="100%" stopColor="hsl(270, 60%, 50%)" stopOpacity="0.4" />
                            </linearGradient>
                            <filter id="hexGlow">
                              <feGaussianBlur stdDeviation="3" result="blur" />
                              <feMerge>
                                <feMergeNode in="blur" />
                                <feMergeNode in="SourceGraphic" />
                              </feMerge>
                            </filter>
                          </defs>
                          <polygon
                            points="50,5 93,27.5 93,72.5 50,95 7,72.5 7,27.5"
                            fill="rgba(60, 30, 100, 0.35)"
                            stroke="hsl(182, 100%, 62%)"
                            strokeWidth="1.5"
                            filter="url(#hexGlow)"
                          />
                          <polygon
                            points="50,18 80,35 80,65 50,82 20,65 20,35"
                            fill="none"
                            stroke="rgba(140, 100, 220, 0.35)"
                            strokeWidth="1"
                          />
                        </svg>
                        {/* Glow */}
                        <div
                          className="absolute inset-0 -m-4 rounded-3xl pointer-events-none"
                          style={{ background: `radial-gradient(circle, ${purple.glowPurple}, transparent 70%)` }}
                        />
                      </div>
                    </div>

                    {/* Format toggle */}
                    <div className="flex justify-end mb-2">
                      <div className="relative">
                        <button
                          onClick={() => setFormatDropdown(!formatDropdown)}
                          className="flex items-center gap-1 text-[10px] transition-colors rounded px-2 py-1"
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            border: '1px solid rgba(140, 100, 200, 0.2)',
                            color: purple.accent,
                          }}
                        >
                          <span className="font-semibold">{displayLabel}</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <AnimatePresence>
                          {formatDropdown && (
                            <motion.div
                              initial={{ opacity: 0, y: -5 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -5 }}
                              className="absolute right-0 top-full mt-1 rounded-lg overflow-hidden z-10 min-w-[130px]"
                              style={{
                                background: 'rgba(25, 15, 45, 0.95)',
                                border: `1px solid ${purple.inputBorder}`,
                                boxShadow: '0 10px 30px rgba(0, 0, 0, 0.6)',
                              }}
                            >
                              {(['ninjaFirst', 'ninjaLast'] as const).map((fmt) => (
                                <button
                                  key={fmt}
                                  onClick={() => { setEmailFormat(fmt); setFormatDropdown(false); }}
                                  className="w-full text-left px-3 py-2 text-xs transition-colors"
                                  style={{
                                    color: emailFormat === fmt ? purple.accent : purple.textSecondary,
                                    background: emailFormat === fmt ? 'rgba(140, 100, 200, 0.1)' : 'transparent',
                                  }}
                                >
                                  {fmt === 'ninjaFirst' ? 'UserNinja@' : 'User@Ninja'}
                                </button>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* Email input row */}
                    <div className="flex flex-col sm:flex-row gap-2 sm:gap-0 mb-1">
                      <div
                        className="flex items-stretch gap-0 rounded-xl overflow-hidden flex-1"
                        style={{ border: `1px solid ${purple.inputBorder}` }}
                      >
                        <input
                          type="text"
                          value={emailPrefix}
                          onChange={e => setEmailPrefix(e.target.value.replace(/[^a-zA-Z0-9._-]/g, ''))}
                          placeholder={emailFormat === 'ninjaFirst' ? 'ninja.2025.servers' : 'user.2025'}
                          className="flex-1 min-w-0 px-4 py-3 text-sm focus:outline-none font-mono"
                          style={{
                            background: purple.inputBg,
                            color: purple.textPrimary,
                            caretColor: purple.accent,
                          }}
                        />
                        <div
                          className="flex items-center px-3 text-xs font-bold tracking-wide select-none shrink-0"
                          style={{
                            background: 'rgba(180, 60, 60, 0.8)',
                            color: 'rgba(255, 220, 220, 0.95)',
                          }}
                        >
                          @Gmail
                        </div>
                        {/* Request OTP - desktop only */}
                        <button
                          onClick={handleRequestOtp}
                          disabled={emailPrefix.trim().length < 3 || isSendingOtp}
                          className="hidden sm:flex items-center gap-1.5 px-4 text-xs font-semibold whitespace-nowrap disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-300"
                          style={{
                            background: 'rgba(255, 255, 255, 0.05)',
                            color: purple.textPrimary,
                          }}
                        >
                          {isSendingOtp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Request OTP'}
                        </button>
                      </div>
                      {/* Request OTP - mobile only */}
                      <button
                        onClick={handleRequestOtp}
                        disabled={emailPrefix.trim().length < 3 || isSendingOtp}
                        className="flex sm:hidden items-center justify-center gap-1.5 w-full py-3 text-xs font-semibold rounded-xl disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-300"
                        style={{
                          background: 'rgba(140, 100, 200, 0.15)',
                          border: `1px solid ${purple.inputBorder}`,
                          color: purple.textPrimary,
                        }}
                      >
                        {isSendingOtp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Request OTP'}
                      </button>
                    </div>

                    {otpRequested && (
                      <motion.p
                        initial={{ opacity: 0, y: -5 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-right text-[11px] font-semibold mb-3 mt-1"
                        style={{ color: 'hsl(150 80% 50%)' }}
                      >
                        OTP Requested
                      </motion.p>
                    )}

                    {/* OTP Section */}
                    <AnimatePresence>
                      {otpRequested && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          transition={{ duration: 0.3 }}
                        >
                          <label
                            className="text-xs font-semibold tracking-wide mb-2 block mt-4"
                            style={{ color: purple.textSecondary }}
                          >
                            OTP
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={otp}
                            onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder=""
                            className="w-full rounded-xl px-4 py-3.5 text-sm font-mono tracking-[0.5em] focus:outline-none mb-5 transition-all duration-300"
                            style={{
                              background: purple.inputBg,
                              color: purple.textPrimary,
                              border: `1px solid ${otp.length >= 4 ? 'rgba(140, 100, 220, 0.5)' : purple.inputBorder}`,
                              caretColor: purple.textPrimary,
                            }}
                          />

                          {/* Privacy checkbox */}
                          <label className="flex items-start gap-3 mb-6 cursor-pointer group">
                            <div
                              onClick={() => setAgreedToPrivacy(!agreedToPrivacy)}
                              className="mt-0.5 w-5 h-5 rounded flex items-center justify-center transition-all shrink-0"
                              style={{
                                background: agreedToPrivacy ? 'hsl(var(--primary))' : 'transparent',
                                border: agreedToPrivacy ? '2px solid hsl(var(--primary))' : `2px solid ${purple.inputBorder}`,
                                boxShadow: agreedToPrivacy ? '0 0 12px hsl(var(--primary) / 0.3)' : 'none',
                              }}
                            >
                              {agreedToPrivacy && <Check className="w-3 h-3" style={{ color: 'hsl(var(--primary-foreground))' }} />}
                            </div>
                            <span className="text-xs leading-relaxed" style={{ color: purple.textSecondary }}>
                              I agree to the{' '}
                              <span style={{ color: purple.accent }} className="underline cursor-pointer">
                                privacy policy
                              </span>{' '}
                              of NinjaServers
                            </span>
                          </label>

                          {/* Submit */}
                          <button
                            onClick={handleSubmit}
                            disabled={!agreedToPrivacy || otp.length < 4 || isVerifying}
                            className="w-full py-3.5 rounded-xl font-orbitron text-sm font-bold tracking-[0.2em] disabled:opacity-20 disabled:cursor-not-allowed transition-all duration-300 flex items-center justify-center gap-2"
                            style={{
                              background: purple.submitGradient,
                              color: purple.submitText,
                              border: '1px solid rgba(160, 120, 220, 0.2)',
                              boxShadow: '0 4px 20px rgba(120, 70, 200, 0.15)',
                            }}
                          >
                            {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : 'SUBMIT'}
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    </div>

                    {/* Footer */}
                    <div
                      className="mt-8 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 px-6 sm:px-8 py-5 rounded-b-2xl"
                      style={{
                        background: 'rgba(0, 0, 0, 0.5)',
                        backdropFilter: 'blur(20px)',
                        borderTop: '1px solid rgba(140, 100, 200, 0.1)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-center gap-4 text-[10px]" style={{ color: purple.textMuted }}>
                        <a href="#" className="hover:text-foreground transition-colors">Privacy Policy</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">About the network</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">Contact Us</a>
                      </div>
                      <p className="text-[9px] mt-2 text-center font-mono" style={{ color: purple.textMuted }}>
                        © NinjaServers 2025-26
                      </p>
                    </div>
                  </motion.div>
                )}

                {/* ───── GENERATING STEP ───── */}
                {step === 'generating' && (
                  <motion.div
                    key="generating"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.4 }}
                    className="flex flex-col items-center justify-center py-16"
                  >
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                      className="mb-8"
                    >
                      <svg width="80" height="80" viewBox="0 0 100 100">
                        <defs>
                          <linearGradient id="genGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="hsl(182, 100%, 62%)" />
                            <stop offset="100%" stopColor="hsl(270, 60%, 60%)" />
                          </linearGradient>
                        </defs>
                        <polygon
                          points="50,5 93,27.5 93,72.5 50,95 7,72.5 7,27.5"
                          fill="none"
                          stroke="url(#genGrad)"
                          strokeWidth="2"
                          strokeDasharray="8 4"
                        />
                        <polygon
                          points="50,20 78,35 78,65 50,80 22,65 22,35"
                          fill="rgba(140, 100, 220, 0.15)"
                          stroke="rgba(140, 100, 220, 0.4)"
                          strokeWidth="1"
                        />
                        <circle cx="50" cy="45" r="6" fill="none" stroke="hsl(182, 100%, 62%)" strokeWidth="1.5" />
                        <line x1="50" y1="51" x2="50" y2="62" stroke="hsl(182, 100%, 62%)" strokeWidth="1.5" />
                        <line x1="50" y1="57" x2="54" y2="57" stroke="hsl(182, 100%, 62%)" strokeWidth="1.5" />
                      </svg>
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.3 }}
                      className="text-center"
                    >
                      <p className="font-orbitron text-xs tracking-[0.25em] mb-3" style={{ color: purple.textPrimary }}>
                        SECURING YOUR IDENTITY
                      </p>
                      <p className="text-[11px] mb-6" style={{ color: purple.textSecondary }}>
                        Generating decentralized cryptographic keys...
                      </p>
                    </motion.div>

                    {/* Progress bar */}
                    <div className="w-full max-w-[240px] h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                      <motion.div
                        className="h-full rounded-full"
                        style={{ background: 'linear-gradient(90deg, hsl(182, 100%, 62%), hsl(270, 60%, 60%))' }}
                        initial={{ width: '0%' }}
                        animate={{ width: `${Math.min(generatingProgress, 100)}%` }}
                        transition={{ duration: 0.3 }}
                      />
                    </div>
                    <p className="text-[10px] mt-2 font-mono" style={{ color: purple.textMuted }}>
                      {Math.round(Math.min(generatingProgress, 100))}%
                    </p>
                  </motion.div>
                )}

                {/* ───── RECOVER IDENTITY STEP ───── */}
                {step === 'recover' && (
                  <motion.div
                    key="recover"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.4 }}
                  >
                    <div className="flex items-center justify-between mb-5">
                      <h2 className="font-orbitron text-xs tracking-[0.2em]" style={{ color: purple.textPrimary }}>
                        RECOVER IDENTITY
                      </h2>
                      <div className="flex items-center gap-1.5">
                        <RefreshCw className="w-4 h-4" style={{ color: 'rgba(255, 200, 80, 0.9)' }} />
                        <span className="text-[10px] font-semibold" style={{ color: 'rgba(255, 200, 80, 0.9)' }}>Returning User</span>
                      </div>
                    </div>

                    <p className="text-xs mb-4 leading-relaxed" style={{ color: purple.textSecondary }}>
                      Your Ninja ID already exists but your local keys are missing. Enter your 12-word recovery phrase to restore access.
                    </p>

                    {/* 12-word input grid */}
                    <div
                      className="rounded-xl p-4 mb-4"
                      style={{
                        background: 'rgba(255, 180, 50, 0.04)',
                        border: '1px solid rgba(255, 180, 50, 0.2)',
                      }}
                    >
                      <div className="grid grid-cols-3 gap-2">
                        {recoveryWords.map((word, i) => (
                          <div key={i} className="flex items-center gap-1">
                            <span className="text-[9px] w-4 text-right shrink-0" style={{ color: purple.textMuted }}>{i + 1}.</span>
                            <input
                              type="text"
                              value={word}
                              onChange={e => {
                                const updated = [...recoveryWords];
                                updated[i] = e.target.value.toLowerCase().replace(/[^a-z]/g, '');
                                setRecoveryWords(updated);
                              }}
                              className="w-full rounded-md px-2 py-1.5 text-[11px] font-mono focus:outline-none transition-all"
                              style={{
                                background: 'rgba(0, 0, 0, 0.3)',
                                border: '1px solid rgba(255, 180, 50, 0.1)',
                                color: purple.textPrimary,
                                caretColor: purple.accent,
                              }}
                              placeholder="word"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Recover button */}
                    <button
                      onClick={handleRecover}
                      disabled={recoveryWords.some(w => !w.trim()) || isRecovering}
                      className="w-full py-3.5 rounded-xl font-orbitron text-sm font-bold tracking-[0.2em] flex items-center justify-center gap-2 transition-all duration-300 disabled:opacity-20 disabled:cursor-not-allowed mb-3"
                      style={{
                        background: purple.submitGradient,
                        color: purple.submitText,
                        border: '1px solid rgba(160, 120, 220, 0.2)',
                        boxShadow: '0 4px 20px rgba(120, 70, 200, 0.15)',
                      }}
                    >
                      {isRecovering ? <Loader2 className="w-4 h-4 animate-spin" /> : 'RECOVER'}
                    </button>

                    {/* Generate new instead — NOW with overwrite warning */}
                    <button
                      onClick={() => setShowOverwriteWarning(true)}
                      className="w-full py-2.5 rounded-xl text-[11px] font-semibold text-center transition-all duration-300"
                      style={{
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(140, 100, 200, 0.15)',
                        color: purple.textSecondary,
                      }}
                    >
                      Lost your phrase? Generate a new identity instead
                    </button>

                    {/* Footer */}
                    <div
                      className="mt-6 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 px-6 sm:px-8 py-5 rounded-b-2xl"
                      style={{
                        background: 'rgba(0, 0, 0, 0.5)',
                        backdropFilter: 'blur(20px)',
                        borderTop: '1px solid rgba(140, 100, 200, 0.1)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-center gap-4 text-[10px]" style={{ color: purple.textMuted }}>
                        <a href="#" className="hover:text-foreground transition-colors">Privacy Policy</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">About the Network</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">Contact Us</a>
                      </div>
                      <p className="text-[9px] mt-2 text-center font-mono" style={{ color: purple.textMuted }}>
                        © NinjaServers 2025-26
                      </p>
                    </div>
                  </motion.div>
                )}

                {/* ───── IDENTITY SECURED STEP ───── */}
                {step === 'identity' && identity && (
                  <motion.div
                    key="identity"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.5 }}
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between mb-5">
                      <h2 className="font-orbitron text-xs tracking-[0.2em]" style={{ color: purple.textPrimary }}>
                        IDENTITY SECURED
                      </h2>
                      <div className="flex items-center gap-1.5">
                        <Shield className="w-4 h-4" style={{ color: 'hsl(150 80% 50%)' }} />
                        <span className="text-[10px] font-semibold" style={{ color: 'hsl(150 80% 50%)' }}>{identityStatusLabel}</span>
                      </div>
                    </div>

                    {/* DID Identifier */}
                    {storedDid && (
                      <div
                        className="rounded-lg px-3 py-2 mb-4 flex items-center gap-2"
                        style={{
                          background: 'rgba(80, 200, 200, 0.06)',
                          border: '1px solid rgba(80, 200, 200, 0.2)',
                        }}
                      >
                        <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'hsl(182 100% 62%)' }} />
                        <code className="text-[9px] font-mono break-all" style={{ color: 'hsl(182 100% 62% / 0.8)' }}>
                          {storedDid}
                        </code>
                      </div>
                    )}

                    {identityState === 'saved' && (
                      <p className="text-[10px] mb-4" style={{ color: purple.textSecondary }}>
                        Loaded from your saved local identity. No new DID was generated.
                      </p>
                    )}

                    {/* Ninja ID card */}
                    <div
                      className="rounded-xl p-5 mb-4"
                      style={{
                        background: 'linear-gradient(135deg, rgba(140, 100, 220, 0.12), rgba(80, 200, 200, 0.06))',
                        border: '1px solid rgba(140, 100, 220, 0.25)',
                        boxShadow: '0 0 40px rgba(130, 80, 200, 0.1)',
                      }}
                    >
                      <div className="flex items-center gap-2 mb-3">
                        <Key className="w-4 h-4" style={{ color: purple.accent }} />
                        <p className="text-[10px] font-semibold tracking-wider" style={{ color: purple.textSecondary }}>
                          YOUR NINJA ID
                        </p>
                      </div>
                      <div
                        className="rounded-lg p-3 mb-1"
                        style={{ background: 'rgba(0, 0, 0, 0.4)', border: '1px solid rgba(140, 100, 200, 0.15)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <code
                            className="font-mono text-[11px] leading-relaxed break-all"
                            style={{ color: purple.accent }}
                          >
                            {identity.publicKey}
                          </code>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(identity.publicKey);
                              setCopiedNinjaId(true);
                              setTimeout(() => setCopiedNinjaId(false), 2000);
                            }}
                            className="p-1.5 rounded-md shrink-0 transition-colors"
                            style={{ color: copiedNinjaId ? 'hsl(150 80% 50%)' : purple.textSecondary }}
                          >
                            {copiedNinjaId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <p className="text-[9px]" style={{ color: purple.textMuted }}>
                        This is your public identity on the NinjaServers network
                      </p>
                    </div>

                    {/* Recovery Phrase — 3x4 grid with copy + confirm */}
                    <div
                      className="rounded-xl p-5 mb-4"
                      style={{
                        background: 'rgba(255, 180, 50, 0.04)',
                        border: '1px solid rgba(255, 180, 50, 0.2)',
                      }}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Shield className="w-4 h-4" style={{ color: 'rgba(255, 200, 80, 0.9)' }} />
                          <p className="text-[10px] font-semibold tracking-wider" style={{ color: 'rgba(255, 200, 80, 0.9)' }}>
                            BACKUP RECOVERY PHRASE
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        {identity.recoveryPhrase.split(' ').map((word, i) => (
                          <div
                            key={i}
                            className="rounded-lg px-2 py-1.5 text-center"
                            style={{
                              background: 'rgba(0, 0, 0, 0.3)',
                              border: '1px solid rgba(255, 180, 50, 0.1)',
                            }}
                          >
                            <span className="text-[9px] mr-1" style={{ color: purple.textMuted }}>{i + 1}.</span>
                            <span className="text-[11px] font-mono" style={{ color: purple.textPrimary }}>{word}</span>
                          </div>
                        ))}
                      </div>

                      {/* Copy to Clipboard */}
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(identity.recoveryPhrase);
                          setCopiedPhrase(true);
                          setTimeout(() => setCopiedPhrase(false), 2000);
                          toast({ title: 'Copied', description: 'Recovery phrase copied to clipboard' });
                        }}
                        className="w-full py-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-2 mb-2 transition-all"
                        style={{
                          background: 'rgba(255, 180, 50, 0.08)',
                          border: '1px solid rgba(255, 180, 50, 0.15)',
                          color: copiedPhrase ? 'hsl(150 80% 50%)' : 'rgba(255, 200, 80, 0.85)',
                        }}
                      >
                        {copiedPhrase ? <><Check className="w-3.5 h-3.5" /> Copied!</> : <><Copy className="w-3.5 h-3.5" /> Copy to Clipboard</>}
                      </button>

                      {/* I have saved this confirmation */}
                      <label className="flex items-center gap-2.5 cursor-pointer mt-1">
                        <div
                          onClick={() => persistSeedSavedState(!seedSaved)}
                          className="w-4.5 h-4.5 rounded flex items-center justify-center transition-all shrink-0"
                          style={{
                            width: '18px',
                            height: '18px',
                            background: seedSaved ? 'hsl(150 80% 40%)' : 'transparent',
                            border: seedSaved ? '2px solid hsl(150 80% 40%)' : '2px solid rgba(255, 180, 50, 0.3)',
                            boxShadow: seedSaved ? '0 0 10px hsl(150 80% 40% / 0.3)' : 'none',
                          }}
                        >
                          {seedSaved && <Check className="w-2.5 h-2.5 text-white" />}
                        </div>
                        <span className="text-[10px] font-semibold" style={{ color: seedSaved ? 'hsl(150 80% 50%)' : 'rgba(255, 200, 80, 0.7)' }}>
                          I have saved my recovery phrase
                        </span>
                      </label>

                      <p className="text-[9px] leading-relaxed mt-2" style={{ color: 'rgba(255, 180, 50, 0.6)' }}>
                        ⚠️ Write these words down. You'll need them to recover your identity if you clear your browser data.
                      </p>
                    </div>

                    {/* Download Key button */}
                    <button
                      onClick={() => downloadIdentityKey(identity)}
                      className="w-full py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 mb-3 transition-all duration-300"
                      style={{
                        background: 'rgba(255, 255, 255, 0.06)',
                        border: '1px solid rgba(140, 100, 220, 0.25)',
                        color: purple.textPrimary,
                      }}
                    >
                      <Download className="w-4 h-4" />
                      Download Identity Key
                    </button>

                    {/* Continue to profile — requires seed saved */}
                    <button
                      onClick={() => setStep('profile')}
                      disabled={!seedSaved}
                      className="w-full py-3.5 rounded-xl font-orbitron text-sm font-bold tracking-[0.2em] flex items-center justify-center gap-2 transition-all duration-300 disabled:opacity-20 disabled:cursor-not-allowed"
                      style={{
                        background: purple.submitGradient,
                        color: purple.submitText,
                        border: '1px solid rgba(160, 120, 220, 0.2)',
                        boxShadow: '0 4px 20px rgba(120, 70, 200, 0.15)',
                      }}
                    >
                      CONTINUE
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    {/* Footer */}
                    <div
                      className="mt-6 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 px-6 sm:px-8 py-5 rounded-b-2xl"
                      style={{
                        background: 'rgba(0, 0, 0, 0.5)',
                        backdropFilter: 'blur(20px)',
                        borderTop: '1px solid rgba(140, 100, 200, 0.1)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-center gap-4 text-[10px]" style={{ color: purple.textMuted }}>
                        <a href="#" className="hover:text-foreground transition-colors">Privacy Policy</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">About the Network</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">Contact Us</a>
                      </div>
                      <p className="text-[9px] mt-2 text-center font-mono" style={{ color: purple.textMuted }}>
                        © NinjaServers 2025-26
                      </p>
                    </div>
                  </motion.div>
                )}

                {/* ───── PROFILE STEP ───── */}
                {step === 'profile' && (
                  <motion.div
                    key="profile"
                    initial={{ opacity: 0, x: 30 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ duration: 0.3 }}
                  >
                    {/* Network status */}
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="font-orbitron text-xs tracking-[0.2em]" style={{ color: purple.textPrimary }}>
                        NINJASERVERS
                      </h2>
                      <div className="flex items-center gap-2">
                        <span
                          className="text-xs font-semibold rounded-full px-3 py-1"
                          style={{
                            color: purple.accent,
                            border: '1px solid hsl(var(--primary) / 0.3)',
                            background: 'hsl(var(--primary) / 0.08)',
                          }}
                        >
                          Network
                        </span>
                        <div className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center">
                          <Check className="w-3 h-3 text-white" />
                        </div>
                      </div>
                    </div>

                    {/* Profile card */}
                    <div
                      className="rounded-xl p-5 mb-4"
                      style={{
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: `1px solid ${purple.inputBorder}`,
                      }}
                    >
                      <div className="flex items-center gap-3 mb-4">
                        <div
                          className="w-12 h-12 rounded-full flex items-center justify-center"
                          style={{
                            background: 'linear-gradient(135deg, rgba(140, 100, 200, 0.3), rgba(80, 40, 140, 0.4))',
                            border: '2px solid rgba(160, 120, 220, 0.3)',
                            boxShadow: '0 0 20px rgba(130, 80, 200, 0.15)',
                          }}
                        >
                          <span className="font-orbitron text-lg font-bold" style={{ color: 'rgba(180, 140, 240, 0.9)' }}>V</span>
                        </div>
                        <div>
                          <p className="text-sm font-semibold" style={{ color: purple.textPrimary }}>VISITOR</p>
                          <p className="text-[10px] tracking-wide" style={{ color: purple.textSecondary }}>Tier 0 · Anonymous</p>
                        </div>
                      </div>

                      {/* DID Identifier */}
                      {storedDid && (
                        <div
                          className="rounded-lg px-3 py-2 mb-3"
                          style={{
                            background: 'rgba(80, 200, 200, 0.04)',
                            border: '1px solid rgba(80, 200, 200, 0.15)',
                          }}
                        >
                          <p className="text-[9px] mb-0.5 tracking-wide" style={{ color: purple.textMuted }}>DID IDENTIFIER</p>
                          <code className="text-[10px] font-mono break-all" style={{ color: 'hsl(182 100% 62% / 0.7)' }}>
                            {storedDid}
                          </code>
                        </div>
                      )}

                      {/* Session ID */}
                      <div
                        className="rounded-lg p-3 mb-3"
                        style={{
                          background: 'rgba(0, 0, 0, 0.3)',
                          border: `1px solid ${purple.inputBorder}`,
                        }}
                      >
                        <p className="text-[10px] mb-1 tracking-wide" style={{ color: purple.textSecondary }}>SESSION ID</p>
                        <div className="flex items-center justify-between">
                          <code className="font-mono text-sm font-bold tracking-widest" style={{ color: purple.accent }}>{sessionId}</code>
                          <button onClick={copySessionId} className="p-1.5 rounded-md transition-colors" style={{ color: copied ? 'hsl(150 80% 50%)' : purple.textSecondary }}>
                            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {/* Info */}
                      <div className="grid grid-cols-2 gap-3 text-[10px] mb-4">
                        <div>
                          <p style={{ color: purple.textSecondary }}>Joined</p>
                          <p className="font-medium" style={{ color: purple.textPrimary }}>{joinedDate || 'Unknown'}</p>
                        </div>
                        <div>
                          <p style={{ color: purple.textSecondary }}>Email</p>
                          <p className="font-medium truncate" style={{ color: purple.textPrimary }}>{resolvedEmail}</p>
                        </div>
                      </div>

                      {isLayer2Verified && (
                        <div className="rounded-xl p-3 mb-3" style={{ background: 'rgba(40, 120, 40, 0.12)', border: '1px solid rgba(100, 220, 120, 0.2)' }}>
                          <p className="text-[10px] font-semibold" style={{ color: '#a5f3c9' }}>GRADE A VERIFIED</p>
                          <p className="text-[10px] leading-relaxed" style={{ color: 'rgba(220, 255, 240, 0.85)' }}>
                            Layer 2 handshake complete. The gate is open.
                          </p>
                        </div>
                      )}

                      {/* Privacy notice */}
                      <div className="text-[10px] leading-relaxed pt-3" style={{ color: purple.textMuted, borderTop: `1px solid ${purple.inputBorder}` }}>
                        🔒 Your identity is fully anonymous. Only the network can internally link metadata if legally required.
                      </div>
                    </div>

                    {!isLayer2OtpMode && !isLayer2Verified && (
                      <button
                        onClick={handleLayer2Verify}
                        aria-disabled={isLayer2Verifying}
                        className="w-full flex items-center justify-between py-3 px-4 rounded-xl mb-3 transition-all duration-300"
                        style={{
                          background: 'rgba(140, 100, 220, 0.12)',
                          border: `1px solid rgba(140, 100, 220, 0.2)`,
                          opacity: isLayer2Verifying ? 0.5 : 1,
                          cursor: isLayer2Verifying ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <Shield className="w-4 h-4" style={{ color: 'rgba(140, 100, 220, 0.7)' }} />
                          <span className="text-xs font-semibold" style={{ color: purple.textSecondary }}>Layer 2 Handshake</span>
                        </div>
                        <span
                          className="text-[9px] font-semibold rounded-full px-2 py-0.5"
                          style={{
                            background: 'rgba(140, 100, 220, 0.15)',
                            border: '1px solid rgba(140, 100, 220, 0.25)',
                            color: 'rgba(140, 100, 220, 0.9)',
                          }}
                        >
                          {isLayer2Verifying ? 'Sending...' : 'Verify Email'}
                        </span>
                      </button>
                    )}

                    {isLayer2OtpMode && (
                      <div className="mb-3">
                        <input
                          type="text"
                          placeholder="Enter 6-digit code"
                          value={layer2Otp}
                          onChange={(e) => setLayer2Otp(e.target.value)}
                          className="w-full py-3 px-4 rounded-xl mb-2 text-sm"
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            border: `1px solid ${purple.inputBorder}`,
                            color: purple.textPrimary,
                          }}
                        />
                        {layer2DevOtp && (
                          <div className="mb-2 text-[10px] text-green-200">
                            Local dev code: <span className="font-semibold">{layer2DevOtp}</span>
                          </div>
                        )}
                        <button
                          onClick={handleLayer2OtpSubmit}
                          disabled={isLayer2Verifying || !layer2Otp}
                          className="w-full py-2 px-4 rounded-xl text-sm font-semibold transition-all duration-300"
                          style={{
                            background: 'rgba(140, 100, 220, 0.8)',
                            border: `1px solid rgba(140, 100, 220, 0.5)`,
                            color: 'white',
                            opacity: (isLayer2Verifying || !layer2Otp) ? 0.5 : 1,
                            cursor: (isLayer2Verifying || !layer2Otp) ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {isLayer2Verifying ? 'Verifying...' : 'Submit Code'}
                        </button>
                      </div>
                    )}

                    {(layer2Status || layer2Error) && (
                      <div className="text-[10px] mb-3" style={{ color: layer2Error ? '#f87171' : '#a78bfa' }}>
                        {layer2Error || layer2Status}
                      </div>
                    )}

                    {/* Public Records toggle */}
                    <button
                      onClick={() => setShowRecords(!showRecords)}
                      className="w-full flex items-center justify-between py-3 px-4 rounded-xl transition-all duration-300 mb-3"
                      style={{
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: `1px solid ${purple.inputBorder}`,
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <Eye className="w-4 h-4" style={{ color: purple.accent }} />
                        <span className="text-xs font-semibold" style={{ color: purple.textPrimary }}>View Public Records</span>
                      </div>
                      <span className="text-[10px]" style={{ color: purple.textSecondary }}>Immutable</span>
                    </button>

                    <AnimatePresence>
                      {showRecords && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden mb-4"
                        >
                          <div
                            className="rounded-xl overflow-hidden"
                            style={{
                              background: 'rgba(0, 0, 0, 0.3)',
                              border: `1px solid ${purple.inputBorder}`,
                            }}
                          >
                            <div
                              className="grid grid-cols-3 px-3 py-2 text-[9px] font-semibold tracking-wider"
                              style={{ color: purple.textSecondary, borderBottom: `1px solid ${purple.inputBorder}` }}
                            >
                              <span>ACTION</span>
                              <span>TARGET</span>
                              <span className="text-right">TIME</span>
                            </div>
                            {activity.map((a, i) => (
                              <div
                                key={i}
                                className="grid grid-cols-3 px-3 py-2 text-[10px]"
                                style={{ borderBottom: i < activity.length - 1 ? `1px solid rgba(140, 100, 200, 0.1)` : 'none' }}
                              >
                                <span style={{ color: purple.textPrimary }}>{a.action}</span>
                                <span className="truncate" style={{ color: purple.textSecondary }}>{a.target}</span>
                                <span className="text-right" style={{ color: purple.textSecondary }}>{a.time}</span>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Upgrade button */}
                    <button
                      className="w-full py-3.5 rounded-xl font-orbitron text-sm font-bold tracking-widest flex items-center justify-center gap-2 transition-all duration-300"
                      style={{
                        background: purple.submitGradient,
                        color: purple.submitText,
                        border: '1px solid rgba(160, 120, 220, 0.2)',
                        boxShadow: '0 4px 20px rgba(120, 70, 200, 0.15)',
                      }}
                    >
                      UPGRADE
                      <ArrowUpRight className="w-4 h-4" />
                    </button>

                    {/* Logout button */}
                    <button
                      onClick={() => {
                        handleLogout();
                        onClose();
                      }}
                      className="w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all duration-300 mt-2"
                      style={{
                        background: 'rgba(255, 60, 60, 0.06)',
                        border: '1px solid rgba(255, 60, 60, 0.15)',
                        color: 'rgba(255, 120, 120, 0.8)',
                      }}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      DISCONNECT SESSION
                    </button>

                    {/* ═══ Immutable Log Feed ═══ */}
                    <div
                      className="mt-4 rounded-xl overflow-hidden"
                      style={{
                        background: 'rgba(0, 0, 0, 0.35)',
                        border: '1px solid rgba(80, 200, 200, 0.12)',
                      }}
                    >
                      <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid rgba(80, 200, 200, 0.08)' }}>
                        <Clock className="w-3 h-3" style={{ color: 'hsl(182 100% 62% / 0.6)' }} />
                        <span className="text-[9px] font-semibold tracking-[0.15em]" style={{ color: 'hsl(182 100% 62% / 0.6)' }}>
                          IMMUTABLE LOG
                        </span>
                        <span className="text-[8px] ml-auto" style={{ color: purple.textMuted }}>read-only</span>
                      </div>
                      {immutableLog.map((entry, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-2 px-3 py-1.5 text-[9px]"
                          style={{ borderBottom: i < immutableLog.length - 1 ? '1px solid rgba(80, 200, 200, 0.05)' : 'none' }}
                        >
                          <div
                            className="w-1.5 h-1.5 rounded-full mt-1 shrink-0"
                            style={{
                              background: entry.type === 'success' ? 'hsl(150 80% 50%)' : 'hsl(182 100% 62% / 0.5)',
                            }}
                          />
                          <div className="flex-1 min-w-0">
                            <span style={{ color: purple.textPrimary }}>{entry.event}</span>
                            <span className="mx-1" style={{ color: purple.textMuted }}>·</span>
                            <span className="truncate" style={{ color: purple.textMuted }}>{entry.detail}</span>
                          </div>
                          <span className="shrink-0" style={{ color: purple.textMuted }}>{entry.time}</span>
                        </div>
                      ))}
                    </div>

                    {/* Footer */}
                    <div
                      className="mt-6 -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 px-6 sm:px-8 py-5 rounded-b-2xl"
                      style={{
                        background: 'rgba(0, 0, 0, 0.5)',
                        backdropFilter: 'blur(20px)',
                        borderTop: '1px solid rgba(140, 100, 200, 0.1)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-center gap-4 text-[10px]" style={{ color: purple.textMuted }}>
                        <a href="#" className="hover:text-foreground transition-colors">Privacy Policy</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">About the Network</a>
                        <span>·</span>
                        <a href="#" className="hover:text-foreground transition-colors">Contact Us</a>
                      </div>
                      <p className="text-[9px] mt-2 text-center font-mono" style={{ color: purple.textMuted }}>
                        © NinjaServers 2025-26
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default VisitorProfileFlow;
