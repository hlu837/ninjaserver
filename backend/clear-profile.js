import 'dotenv/config';
import { supabase } from './supabaseClient.js';
import { getSecret } from './envSecrets.js';

const email = process.argv[2];
if (!email) {
  console.log('Usage: node clear-profile.js <email>');
  console.log('Example: node clear-profile.js user@gmail.com');
  process.exit(1);
}

async function clearProfile() {
  console.log(`🔄 Clearing profile data for: ${email}`);

  try {
    // First, check if profile exists
    const { data: existing, error: checkError } = await supabase
      .from('profiles')
      .select('email, public_key, ninja_id')
      .eq('email', email)
      .maybeSingle();

    if (checkError) {
      console.error('❌ Error checking profile:', checkError.message);
      return;
    }

    if (!existing) {
      console.log('ℹ️ No profile found for this email.');
      return;
    }

    console.log('📋 Found profile:', existing);

    // Clear the identity data by setting to null
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        public_key: null,
        ninja_id: null,
        vbm_seal: null
      })
      .eq('email', email);

    if (updateError) {
      console.error('❌ Error clearing profile:', updateError.message);
      return;
    }

    console.log('✅ Profile data cleared successfully!');
    console.log('The email record remains, but identity fields are now null.');
    console.log('\n📝 Next steps:');
    console.log('1. Clear browser site data for the app');
    console.log('2. Refresh the page and generate a new identity');

  } catch (error) {
    console.error('❌ Unexpected error:', error.message);
  }
}

clearProfile();