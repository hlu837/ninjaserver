const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    'Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
  );
}

const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

/**
 * Stores one immutable L1 vault record per user.
 * IMPORTANT: This function intentionally does not accept or handle derived keys.
 */
async function depositToVault(userId, encryptedData, iv, authTag, integrityHash) {
  if (!userId || typeof userId !== 'string') {
    throw new Error('userId is required and must be a string.');
  }

  if (!encryptedData || typeof encryptedData !== 'string') {
    throw new Error('encryptedData is required and must be a string.');
  }

  if (!iv || typeof iv !== 'string') {
    throw new Error('iv is required and must be a string.');
  }

  if (!authTag || typeof authTag !== 'string') {
    throw new Error('authTag is required and must be a string.');
  }

  if (!integrityHash || typeof integrityHash !== 'string') {
    throw new Error('integrityHash is required and must be a string.');
  }

  // Sovereignty + immutable rule: one L1 vault record per userId.
  const { data: existing, error: selectError } = await supabase
    .from('vault_l1')
    .select('id,user_id')
    .eq('user_id', userId)
    .limit(1);

  if (selectError) {
    throw new Error(`Failed pre-insert vault check: ${selectError.message}`);
  }

  if (existing && existing.length > 0) {
    throw new Error('Immutable rule violation: this userId already has a vault entry.');
  }

  const { data: insertedRows, error: insertError } = await supabase
    .from('vault_l1')
    .insert([
      {
        user_id: userId,
        encrypted_data: encryptedData,
        iv,
        auth_tag: authTag,
        integrity_hash: integrityHash,
      },
    ])
    .select();

  if (insertError) {
    throw new Error(`Failed to deposit into L1 vault: ${insertError.message}`);
  }

  return insertedRows[0];
}

/**
 * Fetches a user's encrypted vault package and verifies storage integrity.
 * IMPORTANT: This function does not accept or handle keys.
 */
async function getVaultByUserId(userId) {
  if (!userId || typeof userId !== 'string') {
    throw new Error('userId is required and must be a string.');
  }

  const { data: row, error: selectError } = await supabase
    .from('vault_l1')
    .select('id,user_id,encrypted_data,iv,auth_tag,integrity_hash,created_at')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();

  if (selectError) {
    throw new Error(`Failed to fetch L1 vault row: ${selectError.message}`);
  }

  if (!row) {
    throw new Error('Vault entry not found for the provided userId.');
  }

  const calculatedIntegrityHash = crypto
    .createHash('sha3-256')
    .update(`${row.encrypted_data}.${row.iv}.${row.auth_tag}`, 'utf8')
    .digest('hex');

  if (calculatedIntegrityHash !== row.integrity_hash) {
    throw new Error('Critical Integrity Violation');
  }

  return row;
}

module.exports = {
  depositToVault,
  getVaultByUserId,
};

