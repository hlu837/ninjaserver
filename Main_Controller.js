const crypto = require('crypto');
const { getVaultByUserId } = require('./L1_Vault_Storage');
const { verifyL2Proof } = require('./L2_Proof');
const { createClient } = require('@supabase/supabase-js');
const { getSecret } = require('./envSecrets');

const supabaseUrl = getSecret('SUPABASE_URL');
const supabaseServiceRoleKey = getSecret('SUPABASE_SERVICE_ROLE_KEY');
const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

function deriveKeyFromDid(did) {
  // DID is did:crystal:<base64url publicKey>
  const publicKeyB64 = did.split(':')[2];
  const publicKey = Buffer.from(publicKeyB64, 'base64url');
  const hash = crypto.createHash('sha3-256');
  hash.update(publicKey);
  return hash.digest().slice(0, 32); // 32 bytes for AES-256
}

async function getProfileByUserId(userId) {
  const { data: userData } = await supabase.auth.admin.getUserById(userId);
  if (!userData?.user?.email) throw new Error('User not found');
  const { data: profile } = await supabase
    .from('profiles')
    .select('public_key')
    .eq('email', userData.user.email)
    .single();
  return profile;
}

async function getIntegrityHash(userId, did) {
  const key = deriveKeyFromDid(did);
  const vaultRow = await getVaultByUserId(userId);
  // Assume integrity_hash is stored plain
  return vaultRow.integrity_hash;
}

/**
 * Main Grade-A verification flow:
 * 1) Get public key from profiles
 * 2) Get integrity hash from vault
 * 3) Verify signature with nonce
 * 4) Audit log on success
 * 5) Return upgraded status + unique session token on success.
 */
async function handleGradeAVerification(userId, did, signature, nonce) {
  const profile = await getProfileByUserId(userId);
  const dilithiumPublicKey = Buffer.from(profile.public_key, 'base64');
  const integrityHash = await getIntegrityHash(userId, did);

  // Combine integrityHash and nonce for signing
  const message = integrityHash + nonce;

  const proofObject = {
    signature,
    timestamp: new Date().toISOString(),
  };

  const isVerified = verifyL2Proof(proofObject, message, dilithiumPublicKey);

  if (!isVerified) {
    const error = new Error('Grade A Verification Failed');
    error.status = 'Grade A Verification Failed';
    throw error;
  }

  // Audit log
  await supabase
    .from('security_logs')
    .insert({
      user_id: userId,
      event_type: 'PQC_VERIFIED',
      status: did,
      timestamp: new Date().toISOString(),
    });

  return {
    user_id: userId,
    status: 'GRADE A VERIFIED',
    sessionToken: crypto.randomUUID(),
    proof: proofObject,
  };
}

module.exports = {
  handleGradeAVerification,
  getIntegrityHash,
};

