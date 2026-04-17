'use client';

import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

const DB_NAME = 'CrystalFlowVault';
const STORE_NAME = 'sovereignKeys';
const DB_VERSION = 1;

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

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64UrlToBytes(base64Url) {
  let base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padding = base64.length % 4;
  if (padding !== 0) {
    base64 += '='.repeat(4 - padding);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseSovereignIdentityBackup(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const parseLabel = (label) => {
    const index = lines.findIndex((line) => line === label || line.startsWith(label));
    if (index === -1) return null;
    const line = lines[index];
    const remainder = line.slice(label.length).trim();
    if (remainder) return remainder;
    return lines[index + 1] ? lines[index + 1].trim() : null;
  };

  const did = parseLabel('DID:');
  const mnemonic = parseLabel('MNEMONIC SEED:') || '';
  const publicKey = parseLabel('DILITHIUM PUBLIC KEY (Base64):');
  const privateKey = parseLabel('DILITHIUM PRIVATE KEY (Base64):');

  if (!did || !publicKey || !privateKey) {
    throw new Error('Invalid backup format');
  }

  return { did, mnemonic, publicKey, privateKey };
}

function normalizeMnemonic(mnemonic) {
  return String(mnemonic)
    .trim()
    .toLowerCase()
    .split(/\s+/g)
    .filter(Boolean)
    .join(' ');
}

async function mnemonicToSeed(mnemonic) {
  const normalized = normalizeMnemonic(mnemonic);
  const data = new TextEncoder().encode(normalized);
  const buffer = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(buffer);
}

function generateMnemonic() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(randomBytes)
    .map((value) => WORDLIST[value % WORDLIST.length])
    .join(' ');
}

async function deriveSovereignIdentityFromMnemonic(mnemonic) {
  const normalized = normalizeMnemonic(mnemonic);
  const seed = await mnemonicToSeed(normalized);
  const { secretKey, publicKey } = ml_dsa65.keygen(seed);
  const did = `did:crystal:${bytesToBase64Url(publicKey)}`;
  return { privateKey: secretKey, publicKey, did, mnemonic: normalized };
}

function deriveMnemonicFromPrivateKey(privateKey) {
  const words = [];
  for (let i = 0; i < 12; i += 1) {
    const index = privateKey[i] % WORDLIST.length;
    words.push(WORDLIST[index]);
  }
  return words.join(' ');
}

/**
 * Opens IndexedDB and returns the database instance.
 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
}

export async function loadKeysFromIndexedDB() {
  const db = await openDB();
  const transaction = db.transaction([STORE_NAME], 'readonly');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get('sovereignIdentity');

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const stored = request.result;
      if (!stored) {
        resolve(null);
        return;
      }
      resolve({
        privateKey: new Uint8Array(stored.privateKey),
        publicKey: new Uint8Array(stored.publicKey),
        did: stored.did,
        mnemonic: stored.mnemonic || '',
      });
    };
    request.onerror = () => reject(request.error);
  });
}

export async function generateSovereignIdentity() {
  const mnemonic = generateMnemonic();
  return deriveSovereignIdentityFromMnemonic(mnemonic);
}

export async function restoreSovereignIdentityFromMnemonic(mnemonic) {
  return deriveSovereignIdentityFromMnemonic(mnemonic);
}

export async function signMessage(privateKey, message) {
  const bytes = typeof message === 'string' ? new TextEncoder().encode(message) : message;
  const signature = ml_dsa65.sign(privateKey, bytes);
  return bytesToBase64Url(signature);
}

export function downloadSovereignIdentityBackup(keys) {
  const publicKeyBase64 = bytesToBase64(keys.publicKey);
  const privateKeyBase64 = bytesToBase64(keys.privateKey);
  const content = [
    '═════════════════════════════════════════════════════════════════════',
    'CRYSTAL FLOW IDENTITY BACKUP',
    '═════════════════════════════════════════════════════════════════════',
    '',
    'WARNING: This file is your only physical proof of identity.',
    'Keep it secret and stored safely. Do not share it with anyone.',
    '',
    `DID: ${keys.did}`,
    '',
    'MNEMONIC SEED: ',
    keys.mnemonic || '',
    '',
    'DILITHIUM PUBLIC KEY (Base64):',
    publicKeyBase64,
    '',
    'DILITHIUM PRIVATE KEY (Base64):',
    privateKeyBase64,
    '',
    'Generated at: ' + new Date().toISOString(),
    '═════════════════════════════════════════════════════════════════════',
  ].join('\n');

  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'crystal-flow-identity-backup.txt';
  a.click();
  URL.revokeObjectURL(url);
}

export async function saveKeysToIndexedDB(keys) {
  const db = await openDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const serializableKeys = {
    privateKey: Array.from(keys.privateKey),
    publicKey: Array.from(keys.publicKey),
    did: keys.did,
    mnemonic: keys.mnemonic || '',
  };
  store.put(serializableKeys, 'sovereignIdentity');
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

/**
 * Imports keys from exported JSON, validates, and saves to IndexedDB.
 */
export async function importSovereignKey(jsonData) {
  try {
    let data = jsonData;
    if (typeof jsonData === 'string') {
      try {
        data = JSON.parse(jsonData);
      } catch {
        data = parseSovereignIdentityBackup(jsonData);
      }
    }

    if (!data.did || !data.publicKey || !data.privateKey) {
      throw new Error('Invalid key format');
    }
    // Validate DID format
    if (!data.did.startsWith('did:crystal:')) {
      throw new Error('Invalid DID');
    }
    // Validate keys can be used
    const privateKey = typeof data.privateKey === 'string'
      ? base64ToBytes(data.privateKey)
      : new Uint8Array(data.privateKey);
    const publicKey = typeof data.publicKey === 'string'
      ? base64ToBytes(data.publicKey)
      : new Uint8Array(data.publicKey);
    // Test sign/verify
    const testMessage = new TextEncoder().encode('test');
    const signature = ml_dsa65.sign(privateKey, testMessage);
    const verified = ml_dsa65.verify(publicKey, testMessage, signature);
    if (!verified) {
      throw new Error('Key validation failed');
    }
    const keys = { privateKey, publicKey, did: data.did, mnemonic: data.mnemonic || '' };
    await saveKeysToIndexedDB(keys);
    return keys;
  } catch (err) {
    throw new Error('Import failed: ' + err.message);
  }
}