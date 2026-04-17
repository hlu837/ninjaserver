const crypto = require('crypto');
const { ml_dsa65 } = require('@noble/post-quantum/ml-dsa');

function normalizeIntegrityHash(integrityHash) {
  if (typeof integrityHash !== 'string' || !/^[0-9a-fA-F]{64}$/.test(integrityHash)) {
    throw new Error('integrityHash must be a 64-character hex string (SHA3-256).');
  }
  return integrityHash.toLowerCase();
}

function normalizePrivateKey(dilithiumPrivateKey) {
  if (Buffer.isBuffer(dilithiumPrivateKey)) {
    return dilithiumPrivateKey;
  }

  if (typeof dilithiumPrivateKey !== 'string' || !dilithiumPrivateKey.trim()) {
    throw new Error('Dilithium private key is required.');
  }

  const value = dilithiumPrivateKey.trim();
  const isHex = /^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0;
  return isHex ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
}

function normalizePublicKey(dilithiumPublicKey) {
  if (Buffer.isBuffer(dilithiumPublicKey)) {
    return dilithiumPublicKey;
  }

  if (typeof dilithiumPublicKey !== 'string' || !dilithiumPublicKey.trim()) {
    throw new Error('Dilithium public key is required.');
  }

  const value = dilithiumPublicKey.trim();
  const isHex = /^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0;
  return isHex ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
}

function buildPublicKeyLink(secretKeyBytes, explicitPublicKeyLink) {
  if (explicitPublicKeyLink && typeof explicitPublicKeyLink === 'string') {
    return explicitPublicKeyLink;
  }

  if (typeof ml_dsa65.getPublicKey === 'function') {
    const publicKeyBytes = Buffer.from(ml_dsa65.getPublicKey(secretKeyBytes));
    const publicKeyFingerprint = crypto
      .createHash('sha3-256')
      .update(publicKeyBytes)
      .digest('hex');
    return `did:key:ml-dsa:${publicKeyFingerprint}`;
  }

  // Fallback link if library/runtime does not expose public-key derivation.
  // Uses a one-way fingerprint to avoid exposing secret material.
  const keyFingerprint = crypto.createHash('sha3-256').update(secretKeyBytes).digest('hex');
  return `did:key:ml-dsa:unresolved:${keyFingerprint}`;
}

/**
 * Signs an L1 integrity hash with Dilithium (ML-DSA) to produce an L2 proof object.
 * This proof can be verified without revealing vault contents.
 */
function generateL2Proof(integrityHash, dilithiumPrivateKey, publicKeyLink) {
  const normalizedHash = normalizeIntegrityHash(integrityHash);
  const secretKeyBytes = normalizePrivateKey(dilithiumPrivateKey);
  const message = Buffer.from(normalizedHash, 'utf8');

  const signatureBytes = Buffer.from(ml_dsa65.sign(secretKeyBytes, message));
  const timestamp = new Date().toISOString();
  const public_key_link = buildPublicKeyLink(secretKeyBytes, publicKeyLink);

  return {
    signature: signatureBytes.toString('base64'),
    timestamp,
    public_key_link,
  };
}

/**
 * Verifies an L2 proof against the message using Dilithium (ML-DSA).
 * Anti-replay: proof timestamp must be within 5 minutes of current time.
 *
 * Returns true if valid + fresh, false otherwise.
 */
function verifyL2Proof(proofObject, message, dilithiumPublicKey) {
  try {
    if (!proofObject || typeof proofObject !== 'object') {
      console.log('L2 VERIFICATION: FAIL');
      return false;
    }

    const { signature, timestamp } = proofObject;
    if (typeof signature !== 'string' || !signature.trim()) {
      console.log('L2 VERIFICATION: FAIL');
      return false;
    }

    if (typeof timestamp !== 'string' || !timestamp.trim()) {
      console.log('L2 VERIFICATION: FAIL');
      return false;
    }

    const ts = Date.parse(timestamp);
    if (Number.isNaN(ts)) {
      console.log('L2 VERIFICATION: FAIL');
      return false;
    }

    const ageMs = Math.abs(Date.now() - ts);
    if (ageMs > 5 * 60 * 1000) {
      console.log('L2 VERIFICATION: FAIL');
      return false;
    }

    const normalizedMessage = normalizeIntegrityHash(message);
    const publicKeyBytes = new Uint8Array(normalizePublicKey(dilithiumPublicKey));
    const messageBytes = new Uint8Array(Buffer.from(normalizedMessage, 'utf8'));
    const signatureBytes = new Uint8Array(Buffer.from(signature.trim(), 'base64'));

    const ok = ml_dsa65.verify(publicKeyBytes, messageBytes, signatureBytes);

    console.log(`L2 VERIFICATION: ${ok ? 'SUCCESS' : 'FAIL'}`);
    return Boolean(ok);
  } catch {
    console.log('L2 VERIFICATION: FAIL');
    return false;
  }
}

module.exports = {
  generateL2Proof,
  verifyL2Proof,
};

