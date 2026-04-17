import 'dotenv/config';
import { supabase } from './supabaseClient.js';

async function testConnection() {
  console.log('Testing Supabase connection...');

  try {
    const { data, error } = await supabase.from('profiles').select('count').limit(1);
    if (error) {
      console.error('❌ Database error:', error.message);
    } else {
      console.log('✅ Database connection works!');
      console.log('Data:', data);
    }
  } catch (e) {
    console.error('❌ Connection error:', e.message);
  }
}

testConnection();