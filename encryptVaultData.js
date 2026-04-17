const crypto = require('crypto');

/**
 * Normalizes a DID-derived key into a 32-byte Buffer for AES-256-GCM.
 * Accepts Buffer, base64 string, or hex string.
 */
function normalizeDidKey(didDerivedKey) {
  if (Buffer.isBuffer(didDerivedKey)) {
    if (didDerivedKey.length !== 32) {
      throw new Error('DID-derived key must be exactly 32 bytes for AES-256-GCM.');
    }
    return didDerivedKey;
  }

  if (typeof didDerivedKey !== 'string' || didDerivedKey.trim().length === 0) {
    throw new Error('A DID-derived key is required and cannot be hardcoded.');
  }

  const trimmed = didDerivedKey.trim();
  const isHex = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const keyBuffer = isHex ? Buffer.from(trimmed, 'hex') : Buffer.from(trimmed, 'base64');

  if (keyBuffer.length !== 32) {
    throw new Error('DID-derived key must decode to exactly 32 bytes.');
  }

  return keyBuffer;
}

function toPlainBuffer(vaultData) {
  if (Buffer.isBuffer(vaultData)) return vaultData;
  if (typeof vaultData === 'string') return Buffer.from(vaultData, 'utf8');
  return Buffer.from(JSON.stringify(vaultData), 'utf8');
}

/**
 * Trustless vault encryption using only caller-provided DID-derived key material.
 * Returns encryption artifacts + integrity fingerprint.
 */
function encryptVaultData(vaultData, didDerivedKey) {
  const key = normalizeDidKey(didDerivedKey);
  const iv = crypto.randomBytes(12); // 96-bit IV recommended for GCM.
  const plaintext = toPlainBuffer(vaultData);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const encryptedData = encrypted.toString('base64');
  const ivBase64 = iv.toString('base64');
  const authTagBase64 = authTag.toString('base64');

  // Fingerprint the full encrypted envelope so integrity is externally verifiable.
  const integrityHash = crypto
    .createHash('sha3-256')
    .update(`${encryptedData}.${ivBase64}.${authTagBase64}`, 'utf8')
    .digest('hex');

  return {
    encryptedData,
    iv: ivBase64,
    authTag: authTagBase64,
    integrityHash,
  };
}

/**
 * Decrypts vault data using the provided DID-derived key.
 */
function decryptVaultData(encryptedData, iv, authTag, didDerivedKey) {
  const key = normalizeDidKey(didDerivedKey);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedData, 'base64')), decipher.final()]);
  return decrypted;
}

module.exports = {
  encryptVaultData,
  decryptVaultData,
};

