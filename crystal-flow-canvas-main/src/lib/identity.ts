import nacl from 'tweetnacl';
import { encodeBase64, decodeBase64 } from 'tweetnacl-util';

const STORAGE_KEYS = {
  did: 'ninja_did',
  publicKey: 'ninja_public_key',
  recoveryPhrase: 'ninja_recovery_phrase',
  secretKey: 'ninja_secret_key',
} as const;

// BIP39-like wordlist (2048 words subset - using a compact 128-word list for simplicity)
const WORDLIST = [
  'abandon','ability','able','about','above','absent','absorb','abstract',
  'absurd','abuse','access','accident','account','accuse','achieve','acid',
  'acoustic','acquire','across','action','actor','actress','actual','adapt',
  'add','addict','address','adjust','admit','adult','advance','advice',
  'aerobic','affair','afford','afraid','again','age','agent','agree',
  'ahead','aim','air','airport','aisle','alarm','album','alcohol',
  'alert','alien','all','alley','allow','almost','alone','alpha',
  'already','also','alter','always','amateur','amazing','among','amount',
  'amused','analyst','anchor','ancient','anger','angle','angry','animal',
  'ankle','announce','annual','another','answer','antenna','antique','anxiety',
  'any','apart','apology','appear','apple','approve','april','arch',
  'arctic','area','arena','argue','arm','armed','armor','army',
  'around','arrange','arrest','arrive','arrow','art','artefact','artist',
  'artwork','ask','aspect','assault','asset','assist','assume','asthma',
  'athlete','atom','attack','attend','attitude','attract','auction','audit',
  'august','aunt','author','auto','autumn','average','avocado','avoid',
];

export interface NinjaIdentity {
  publicKey: string;
  secretKey: string;
  recoveryPhrase: string;
}

const normalizeRecoveryPhrase = (phrase: string) =>
  phrase
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');

const deriveSeedFromPhrase = (phrase: string): Uint8Array => {
  const normalizedPhrase = normalizeRecoveryPhrase(phrase);
  const phraseBytes = new TextEncoder().encode(normalizedPhrase);
  return nacl.hash(phraseBytes).slice(0, 32);
};

const createIdentityFromPhrase = (phrase: string): NinjaIdentity => {
  const normalizedPhrase = normalizeRecoveryPhrase(phrase);
  const keyPair = nacl.sign.keyPair.fromSeed(deriveSeedFromPhrase(normalizedPhrase));

  return {
    publicKey: encodeBase64(keyPair.publicKey),
    secretKey: encodeBase64(keyPair.secretKey),
    recoveryPhrase: normalizedPhrase,
  };
};

export function getDidFromPublicKey(publicKey: string): string {
  const raw = Uint8Array.from(atob(publicKey), (char) => char.charCodeAt(0));
  const hexKey = Array.from(raw)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  return `did:ninja:${hexKey}`;
}

export function signMessage(secretKey: string, message: string): string {
  const privateKey = decodeBase64(secretKey);
  const messageBytes = new TextEncoder().encode(message);
  const signature = nacl.sign.detached(messageBytes, privateKey);
  return encodeBase64(signature);
}

export function createIdentity(publicKey: string, secretKey: string, recoveryPhrase = ''): NinjaIdentity {
  return {
    publicKey,
    secretKey,
    recoveryPhrase: normalizeRecoveryPhrase(recoveryPhrase),
  };
}

export function generateIdentity(): NinjaIdentity {
  const randomValues = new Uint16Array(12);
  globalThis.crypto.getRandomValues(randomValues);

  const recoveryPhrase = Array.from(randomValues, (value) => WORDLIST[value % WORDLIST.length]).join(' ');
  return createIdentityFromPhrase(recoveryPhrase);
}

export function saveIdentityLocally(identity: NinjaIdentity) {
  localStorage.setItem(STORAGE_KEYS.publicKey, identity.publicKey);
  localStorage.setItem(STORAGE_KEYS.secretKey, identity.secretKey);
  localStorage.setItem(STORAGE_KEYS.recoveryPhrase, normalizeRecoveryPhrase(identity.recoveryPhrase));
  localStorage.setItem(STORAGE_KEYS.did, getDidFromPublicKey(identity.publicKey));
}

export function getStoredIdentity(): NinjaIdentity | null {
  const publicKey = localStorage.getItem(STORAGE_KEYS.publicKey);
  const secretKey = localStorage.getItem(STORAGE_KEYS.secretKey);
  const recoveryPhrase = localStorage.getItem(STORAGE_KEYS.recoveryPhrase);
  if (publicKey && secretKey && recoveryPhrase) {
    if (!localStorage.getItem(STORAGE_KEYS.did)) {
      localStorage.setItem(STORAGE_KEYS.did, getDidFromPublicKey(publicKey));
    }

    return {
      publicKey,
      secretKey,
      recoveryPhrase: normalizeRecoveryPhrase(recoveryPhrase),
    };
  }
  return null;
}

export function recoverIdentityFromPhrase(phrase: string): NinjaIdentity | null {
  const normalizedPhrase = normalizeRecoveryPhrase(phrase);
  const words = normalizedPhrase ? normalizedPhrase.split(' ') : [];
  if (words.length !== 12) return null;

  // Validate all words exist in wordlist
  for (const word of words) {
    if (!WORDLIST.includes(word)) return null;
  }

  return createIdentityFromPhrase(normalizedPhrase);
}

export function downloadIdentityKey(identity: NinjaIdentity) {
  const content = [
    '═══════════════════════════════════════════',
    '  NINJASERVERS — DECENTRALIZED IDENTITY KEY',
    '═══════════════════════════════════════════',
    '',
    '⚠️  KEEP THIS FILE SECRET AND SAFE',
    '',
    `PUBLIC KEY (Ninja ID):`,
    identity.publicKey,
    '',
    `RECOVERY PHRASE:`,
    identity.recoveryPhrase,
    '',
    `SECRET KEY:`,
    identity.secretKey,
    '',
    '═══════════════════════════════════════════',
    `Generated: ${new Date().toISOString()}`,
    '═══════════════════════════════════════════',
  ].join('\n');

  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ninja-identity-key.txt';
  a.click();
  URL.revokeObjectURL(url);
}
