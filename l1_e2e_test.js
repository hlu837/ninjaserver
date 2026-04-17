const crypto = require('crypto');
const { encryptVaultData } = require('./encryptVaultData');
const { depositToVault, getVaultByUserId } = require('./L1_Vault_Storage');

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value.trim();
}

async function run() {
  const userId = requireEnv('TEST_USER_ID');
  const didDerivedKey = requireEnv('TEST_DID_DERIVED_KEY');

  const payload = {
    scope: 'L1_TRUSTLESS_E2E',
    userId,
    nonce: crypto.randomBytes(16).toString('hex'),
    createdAt: new Date().toISOString(),
  };

  const encryptedPackage = encryptVaultData(payload, didDerivedKey);

  try {
    await depositToVault(
      userId,
      encryptedPackage.encryptedData,
      encryptedPackage.iv,
      encryptedPackage.authTag,
      encryptedPackage.integrityHash
    );
    console.log('Deposit step: SUCCESS');
  } catch (error) {
    if (String(error.message).includes('Immutable rule violation')) {
      console.log('Deposit step: SKIPPED (immutable row already exists)');
    } else {
      throw error;
    }
  }

  const vaultRow = await getVaultByUserId(userId);

  console.log('Read + integrity step: SUCCESS');
  console.log(
    JSON.stringify(
      {
        user_id: vaultRow.user_id,
        hasEncryptedData: Boolean(vaultRow.encrypted_data),
        hasIv: Boolean(vaultRow.iv),
        hasAuthTag: Boolean(vaultRow.auth_tag),
        integrity_hash: vaultRow.integrity_hash,
        created_at: vaultRow.created_at,
      },
      null,
      2
    )
  );
}

run().catch((error) => {
  console.error('L1 E2E FAILED:', error.message);
  process.exit(1);
});

