import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import crypto, { createHmac } from 'crypto';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';
import { getSecret } from './envSecrets.js';
import { supabase, upsertVerificationCode, getVerificationCode, deleteVerificationCode, upsertProfileIdentity, getProfileByEmail, getProfileByPublicKey, getProfileByDid } from './supabaseClient.js';

// Check Supabase configuration on startup
const supabaseUrl = getSecret('SUPABASE_URL');
const supabaseServiceRoleKey = getSecret('SUPABASE_SERVICE_ROLE_KEY');
if (!supabaseUrl || !supabaseServiceRoleKey) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables');
  process.exit(1);
} else {
  console.log('✅ Supabase configuration loaded successfully');
}

const app = express();
const PORT = process.env.PORT || 3000;

const databaseUrl = getSecret('DATABASE_URL') || process.env.DATABASE_URL;
const pool = databaseUrl
  ? new Pool({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } })
  : null;

if (!databaseUrl) {
  console.warn('⚠️ DATABASE_URL is not configured. /api/log-action and /api/logs/:email endpoints will not work until the database connection is provided.');
}

if (pool) {
  (async () => {
    try {
      await pool.query("ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_verified boolean DEFAULT false;");
      console.log('✅ Ensured profiles.is_verified column exists');
    } catch (error) {
      console.error('Failed to ensure profiles.is_verified column:', error);
    }
  })();
}

// Store verification codes in Supabase table `verification_codes`

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:8080,http://localhost:5173,http://localhost:8081,https://crystal-flow-canvas.lovable.app,https://lovable.app,https://05f59140-ddfd-4a75-8f66-2fe297885424.lovableproject.com')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g., curl, Postman)
    if (!origin) {
      console.log('CORS: request without origin allowed');
      return callback(null, true);
    }

    const isAllowedOrigin = () => {
      // Allow wildcard (e.g., set ALLOWED_ORIGINS='*' in env)
      if (allowedOrigins.includes('*')) return true;

      // Allow exact matches from the configured allowlist
      if (allowedOrigins.includes(origin)) return true;

      // Allow all localhost/127.0.0.1 origins on any port for local development
      if (typeof origin === 'string') {
        const normalized = origin.replace(/^https?:\/\//i, '');
        const hostname = normalized.split(':')[0];
        if (hostname === 'localhost' || hostname === '127.0.0.1') return true;

        // Allow any HTTPS subdomain of lovable.app (e.g. preview domains).
        if (hostname === 'lovable.app' || hostname.endsWith('.lovable.app')) return true;
      }

      return false;
    };

    const allowed = isAllowedOrigin();
    console.log(`CORS: origin=${origin} allowed=${allowed}`);

    if (allowed) {
      console.log(`CORS: allowing origin ${origin}`);
      return callback(null, true);
    }

    console.warn(`CORS: blocking origin ${origin}`);
    // Do not send CORS headers for disallowed origins.
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));
app.use(express.json());

// Simple request logging to help debug API calls
app.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`, req.body);
  next();
});

app.get('/', (req, res) => {
  res.send(
    "Server is running. Use /api/debug to check env vars or POST to /api/send-verification-email to send a code."
  );
});

app.get('/api/debug', async (req, res) => {
  res.json({
    env: {
      BREVO_API_KEY: !!process.env.BREVO_API_KEY,
      SUPABASE_URL: !!process.env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      PORT: process.env.PORT || null,
    },
  });
});

app.post('/api/save-public-key', async (req, res) => {
  const { did } = req.body;
  if (!did || typeof did !== 'string') {
    return res.status(400).json({ error: 'did is required' });
  }

  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization token required' });
  }

  const accessToken = authHeader.slice('Bearer '.length).trim();
  if (!accessToken) {
    return res.status(401).json({ error: 'Invalid authorization token' });
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !authData?.user?.email) {
      return res.status(401).json({ error: 'Unable to authenticate user' });
    }

    const email = authData.user.email;
    const prefix = 'did:crystal:';
    if (!did.startsWith(prefix)) {
      return res.status(400).json({ error: 'Invalid DID format' });
    }

    const publicKeyBase64Url = did.slice(prefix.length).trim();
    let publicKeyBytes;
    try {
      publicKeyBytes = Buffer.from(publicKeyBase64Url, 'base64url');
    } catch (e) {
      return res.status(400).json({ error: 'Invalid DID public key encoding' });
    }
    const publicKey = publicKeyBytes.toString('base64');

    const { data: existingProfile, error: checkError } = await getProfileByEmail(email);
    if (checkError) {
      console.error('Supabase profile check error:', checkError);
      return res.status(500).json({ error: 'Failed to check existing profile' });
    }

    if (existingProfile) {
      if (existingProfile.public_key !== publicKey) {
        return res.status(403).json({ error: 'This account is already pinned to a different public key' });
      }

      // Already pinned to this key, no change needed.
      return res.json({ message: 'Public key already pinned', email, did });
    }

    // Ensure the public key is not already bound to a different email.
    const { data: keyOwner, error: keyCheckError } = await getProfileByPublicKey(publicKey);
    if (keyCheckError) {
      console.error('Supabase public key lookup error:', keyCheckError);
      return res.status(500).json({ error: 'Failed to check public key' });
    }
    if (keyOwner && keyOwner.email !== email) {
      return res.status(409).json({ error: 'This public key is already registered to another email' });
    }

    const { error: insertError } = await upsertProfileIdentity(email, publicKey, did, null);
    if (insertError) {
      console.error('Supabase save public key error:', insertError);
      return res.status(500).json({ error: 'Failed to save public key' });
    }

    res.json({ message: 'Public key pinned to email', email, did });
  } catch (error) {
    console.error('Save public key error:', error);
    res.status(500).json({ error: error.message || 'Save public key failed' });
  }
});

app.post('/api/check-public-key', async (req, res) => {
  const { did } = req.body;
  if (!did || typeof did !== 'string') {
    return res.status(400).json({ error: 'did is required' });
  }

  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization token required' });
  }

  const accessToken = authHeader.slice('Bearer '.length).trim();
  if (!accessToken) {
    return res.status(401).json({ error: 'Invalid authorization token' });
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !authData?.user?.email) {
      return res.status(401).json({ error: 'Unable to authenticate user' });
    }

    const email = authData.user.email;
    const prefix = 'did:crystal:';
    if (!did.startsWith(prefix)) {
      return res.status(400).json({ error: 'Invalid DID format' });
    }

    const publicKeyBase64Url = did.slice(prefix.length).trim();
    let publicKeyBytes;
    try {
      publicKeyBytes = Buffer.from(publicKeyBase64Url, 'base64url');
    } catch (e) {
      return res.status(400).json({ error: 'Invalid DID public key encoding' });
    }
    const publicKey = publicKeyBytes.toString('base64');

    const { data: existingProfile, error: checkError } = await getProfileByEmail(email);
    if (checkError) {
      console.error('Supabase profile check error:', checkError);
      return res.status(500).json({ error: 'Failed to check existing profile' });
    }
    if (!existingProfile || !existingProfile.public_key) {
      return res.json({ match: false, reason: 'No pinned public key found for this email' });
    }

    const match = existingProfile.public_key === publicKey;
    return res.json({ match, reason: match ? 'Pinned key matches' : 'Pinned key does not match' });
  } catch (error) {
    console.error('Check public key error:', error);
    res.status(500).json({ error: error.message || 'Failed to verify pinned key' });
  }
});

app.post('/api/send-verification-email', async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: 'Email required' });
  }

  // Generate 6-digit verification code
  const code = Math.floor(100000 + Math.random() * 900000).toString();

  // Store code with timestamp (expires in 10 minutes)
  const { error: storeError } = await upsertVerificationCode(email, code);
  if (storeError) {
    console.error('Supabase store error:', storeError);
    return res.status(500).json({ error: 'Failed to store verification code' });
  }

  try {
    const brevoApiKey = process.env.BREVO_API_KEY;
    const fromEmail = process.env.FROM_EMAIL || process.env.BREVO_FROM_EMAIL;
    const fromName = process.env.FROM_NAME || process.env.BREVO_FROM_NAME || 'Crystal Flow';

    if (!brevoApiKey) {
      console.error('Missing environment variable: BREVO_API_KEY');
      return res.status(500).json({ error: 'Server configuration error' });
    }

    if (!fromEmail) {
      console.error('Missing FROM_EMAIL (or BREVO_FROM_EMAIL). Brevo usually requires a verified sender.');
      return res.status(500).json({
        error: 'Server configuration error',
        detail: 'Missing FROM_EMAIL (verified Brevo sender required).',
      });
    }

    // Use Brevo API
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { email: fromEmail, name: fromName },
        to: [{ email }],
        subject: 'Your Crystal Flow Verification Code',
        htmlContent: `<p>Your verification code is: <strong>${code}</strong></p><p>It expires in 10 minutes.</p>`,
        textContent: `Your verification code is: ${code}. It expires in 10 minutes.`,
      }),
    });

    if (!response.ok) {
      const errorData = await response.text();
      throw new Error(`Brevo API error: ${response.status} ${errorData}`);
    }

    const payload = { message: 'Verification email sent' };

    // Developer experience: in local dev, include OTP so you can proceed even if provider blocks delivery.
    // Never return OTP codes in production responses.
    if (process.env.NODE_ENV !== 'production') {
      payload.dev_otp = code;
    }

    console.log('Verification email response payload:', payload);
    res.json(payload);
  } catch (error) {
    console.error('Email sending error:', error);
    if (process.env.NODE_ENV !== 'production') {
      console.warn('Brevo send failed in dev mode, returning dev OTP for local testing.');
      const fallbackPayload = {
        message: 'Failed to send email via Brevo, use local OTP instead.',
        dev_otp: code,
        warning: error?.message || String(error),
      };
      console.log('Verification email fallback payload:', fallbackPayload);
      return res.json(fallbackPayload);
    }
    res.status(500).json({
      error: 'Failed to send email',
      detail: error?.message || String(error),
      stack: error?.stack,
    });
  }
});

app.post('/api/verify-email', async (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) {
    return res.status(400).json({ error: 'Email and code required' });
  }

  const { data: stored, error: fetchError } = await getVerificationCode(email);
  if (fetchError) {
    console.error('Supabase fetch error:', fetchError);
    return res.status(500).json({ error: 'Failed to retrieve verification code' });
  }

  if (!stored) {
    return res.status(400).json({ error: 'No verification code found' });
  }

  const storedTimestamp = new Date(stored.created_at).getTime();
  if (Date.now() - storedTimestamp > 10 * 60 * 1000) {
    await deleteVerificationCode(email);
    return res.status(400).json({ error: 'Verification code expired' });
  }

  if (stored.code !== code) {
    return res.status(400).json({ error: 'Invalid verification code' });
  }

  // Update profile to verified
  const { error: updateError } = await supabase
    .from('profiles')
    .update({ is_verified: true })
    .eq('email', email);
  if (updateError) {
    const message = String(updateError.message || '');
    if (message.includes('is_verified')) {
      console.warn('Skipping is_verified update because column does not exist');
    } else {
      console.error('Supabase update verified error:', updateError);
      return res.status(500).json({ error: 'Failed to update verification status' });
    }
  }

  await deleteVerificationCode(email);
  res.json({ message: 'Email verified successfully' });
});

app.post('/api/log-action', async (req, res) => {
  if (!pool) {
    console.warn('Log action skipped because database connection is not configured');
    return res.json({ success: true, skipped: true });
  }

  const { email, event, detail } = req.body;
  if (!email || !event) {
    return res.status(400).json({ message: 'email and event required' });
  }

  try {
    await pool.query(
      'INSERT INTO network_logs (email, event, detail) VALUES ($1, $2, $3)',
      [email, event, detail || null]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Network log insert error:', error);
    res.json({ success: false, error: 'Failed to log action' });
  }
});

app.get('/api/logs/email/:email', async (req, res) => {
  const { email } = req.params;
  if (!email) {
    return res.status(400).json({ error: 'Email parameter required' });
  }

  if (!pool) {
    console.warn('Log query skipped because database connection is not configured');
    return res.json({ logs: [] });
  }

  try {
    const result = await pool.query(
      'SELECT event, detail, created_at FROM network_logs WHERE email = $1 ORDER BY created_at DESC LIMIT 50',
      [email]
    );
    res.json({ logs: result.rows });
  } catch (error) {
    console.error('Network log query error:', error);
    res.json({ logs: [] });
  }
});

app.get('/api/logs/did/:did', async (req, res) => {
  const { did } = req.params;
  if (!did) {
    return res.status(400).json({ error: 'DID parameter required' });
  }

  if (!pool) {
    console.warn('Log query skipped because database connection is not configured');
    return res.json({ logs: [] });
  }

  try {
    // First, get the email associated with the DID
    const { data: profile, error: profileError } = await getProfileByDid(did);
    if (profileError) {
      console.error('Supabase profile lookup error:', profileError);
      return res.status(500).json({ error: 'Failed to lookup profile' });
    }
    if (!profile) {
      return res.status(404).json({ error: 'DID not found' });
    }

    const result = await pool.query(
      'SELECT event, detail, created_at FROM network_logs WHERE email = $1 ORDER BY created_at DESC LIMIT 50',
      [profile.email]
    );
    res.json({ logs: result.rows });
  } catch (error) {
    console.error('Network log query error:', error);
    res.status(500).json({ error: 'Failed to retrieve logs' });
  }
});

app.post('/api/register-id', async (req, res) => {
  console.log('--- START REGISTRATION ---');
  console.log('Payload:', req.body);

  const { email, public_key, force } = req.body;
  if (!email || !public_key) {
    return res.status(400).json({ error: 'Email and public_key are required' });
  }

  const normalizedPublicKey = String(public_key).trim();
  const hexRegex = /^[0-9a-fA-F]{64}$/;
  if (!hexRegex.test(normalizedPublicKey)) {
    return res.status(400).json({ error: 'public_key must be a valid 64-character hex string' });
  }

  // NEW: Check if identity already exists for this email
  let profileAlreadyRegistered = false;
  try {
    const { data: existingProfile, error: checkError } = await getProfileByEmail(email);
    if (checkError) {
      console.error('Supabase profile check error:', checkError);
      return res.status(500).json({ error: 'Failed to check existing identity' });
    }
    if (existingProfile) {
      if (existingProfile.public_key === normalizedPublicKey) {
        console.log('Identity already registered for this email with same public key:', email);
        profileAlreadyRegistered = true;
      } else if (!force) {
        console.log('Identity already exists for email:', email);
        return res.status(409).json({
          success: false,
          message: 'Identity already registered for this email. Use recovery to access it.',
        });
      }
    }

    // Also ensure the provided public key isn't already registered to another email
    const { data: existingByKey, error: keyCheckError } = await getProfileByPublicKey(normalizedPublicKey).catch(e => ({ data: null, error: e }));
    if (keyCheckError) {
      console.error('Supabase public key check error:', keyCheckError);
      return res.status(500).json({ error: 'Failed to check public key uniqueness' });
    }
    if (existingByKey && existingByKey.email !== email) {
      console.log('Public key already registered to email:', existingByKey.email);
      return res.status(409).json({ success: false, message: 'Public key already registered to another account' });
    }
  } catch (error) {
    console.error('Error checking existing identity:', error);
    return res.status(500).json({ error: 'Database error during identity check' });
  }

  const vbmSecret = getSecret('VBM_SECRET');
  if (!vbmSecret) {
    console.error('Missing VBM_SECRET');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  const message = `${email}:${normalizedPublicKey}`;
  const vbmSeal = createHmac('sha256', vbmSecret).update(message).digest('hex');
  const ninja_id = `did:ninja:${normalizedPublicKey.slice(0, 10)}`;

  try {
    const { error: profileError } = await upsertProfileIdentity(email, normalizedPublicKey, ninja_id, !!force);
    if (profileError) {
      console.error('Supabase profile update error:', profileError);
      return res.status(500).json({ error: 'Failed to register ninja identity' });
    }

    // Generate 6-digit verification code
    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // Store code with timestamp (expires in 10 minutes)
    const { error: storeError } = await upsertVerificationCode(email, code);
    if (storeError) {
      console.error('Supabase store error:', storeError);
      return res.status(500).json({ error: 'Failed to store verification code' });
    }

    try {
      const brevoApiKey = process.env.BREVO_API_KEY;
      const fromEmail = process.env.FROM_EMAIL || process.env.BREVO_FROM_EMAIL;
      const fromName = process.env.FROM_NAME || process.env.BREVO_FROM_NAME || 'Crystal Flow';

      if (!brevoApiKey || !fromEmail) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn('Brevo email disabled in development: returning local dev OTP instead.');
          return res.json({ message: 'Verification code generated for local development.', dev_otp: code });
        }

        if (!brevoApiKey) {
          console.error('Missing environment variable: BREVO_API_KEY');
          return res.status(500).json({ error: 'Server configuration error' });
        }

        console.error('Missing FROM_EMAIL (or BREVO_FROM_EMAIL). Brevo usually requires a verified sender.');
        return res.status(500).json({
          error: 'Server configuration error',
          detail: 'Missing FROM_EMAIL (verified Brevo sender required).',
        });
      }

      // Use Brevo API
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { email: fromEmail, name: fromName },
          to: [{ email }],
          subject: 'Your Crystal Flow Verification Code',
          htmlContent: `<p>Your verification code is: <strong>${code}</strong></p><p>It expires in 10 minutes.</p>`,
          textContent: `Your verification code is: ${code}. It expires in 10 minutes.`,
        }),
      });

      if (!response.ok) {
        const errorData = await response.text();
        if (process.env.NODE_ENV !== 'production') {
          console.warn('Brevo API error in development, returning local dev OTP instead.', errorData);
          return res.json({ message: 'Verification code generated for local development.', dev_otp: code });
        }
        throw new Error(`Brevo API error: ${response.status} ${errorData}`);
      }

      const payload = { message: 'Verification email sent.' };

      // Developer experience: in local dev, include OTP so you can proceed even if provider blocks delivery.
      // Never return OTP codes in production responses.
      if (process.env.NODE_ENV !== 'production') {
        payload.dev_otp = code;
      }

        if (pool) {
        try {
          await pool.query(
            'INSERT INTO network_logs (email, event, detail) VALUES ($1, $2, $3)',
            [email, 'IDENTITY_REGISTERED', 'Ninja ID created and anchored to network']
          );
        } catch (logError) {
          console.error('Network log insert error after registration:', logError);
        }
      } else {
        console.warn('Skipping identity registration log because DATABASE_URL is not configured.');
      }

      console.log('✅ Registration successful for:', email);
      res.json(payload);
    } catch (error) {
      console.error('Email sending error:', error);
      // Return the underlying error message + stack for debugging (safe for dev; remove in production)
      res.status(500).json({
        error: 'Failed to send email',
        detail: error?.message || String(error),
        stack: error?.stack
      });
    }
  } catch (error) {
    console.error('Supabase Error:', error);
    return res.status(500).json({ error: 'Database error during registration' });
  }
});

app.post('/api/check-identity', async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: 'Email required' });
  }

  try {
    const { data, error } = await getProfileByEmail(email);

    if (error) {
      console.error('Supabase profile lookup error:', error);
      return res.status(500).json({ error: 'Failed to check identity' });
    }

    if (data) {
      res.json({
        exists: true,
        public_key: data.public_key
      });
    } else {
      res.json({ exists: false });
    }
  } catch (error) {
    console.error('Supabase Error:', error);
    res.status(500).json({ error: 'Database error during identity check' });
  }
});

app.get('/api/grade-a-verify', async (req, res) => {
  const { email, did } = req.query;
  if (!email || !did || Array.isArray(email) || Array.isArray(did)) {
    return res.status(400).json({ error: 'Missing required query params: email, did.' });
  }

  try {
    const { data: profile, error } = await getProfileByEmail(email);
    if (error) {
      console.error('Supabase profile lookup error:', error);
      return res.status(500).json({ error: 'Failed to fetch profile' });
    }
    if (!profile || !profile.public_key) {
      return res.status(404).json({ error: 'Identity not registered' });
    }

    const expectedDid = `did:ninja:${profile.public_key}`;
    if (did !== expectedDid) {
      return res.status(400).json({ error: 'DID does not match registered public key.' });
    }

    const integrityHash = crypto.createHash('sha256').update(`${email}:${did}`).digest('hex');
    const nonce = crypto.randomUUID();
    return res.json({ integrityHash, nonce });
  } catch (error) {
    console.error('Grade A challenge error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to generate Layer 2 challenge.' });
  }
});

app.post('/api/grade-a-verify', async (req, res) => {
  const { email, did, signature, nonce } = req.body;
  if (!email || !did || !signature || !nonce) {
    return res.status(400).json({ error: 'Missing required fields: email, did, signature, nonce.' });
  }

  try {
    const { data: profile, error } = await getProfileByEmail(email);
    if (error) {
      console.error('Supabase profile lookup error:', error);
      return res.status(500).json({ error: 'Failed to fetch profile' });
    }
    if (!profile || !profile.public_key) {
      return res.status(404).json({ error: 'Identity not registered' });
    }

    const expectedDid = `did:ninja:${profile.public_key}`;
    if (did !== expectedDid) {
      return res.status(400).json({ error: 'DID does not match registered public key.' });
    }

    const integrityHash = crypto.createHash('sha256').update(`${email}:${did}`).digest('hex');
    const message = `${integrityHash}${nonce}`;
    const publicKeyBytes = Buffer.from(profile.public_key, 'hex');
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const publicKeyDer = Buffer.concat([spkiPrefix, publicKeyBytes]);
    const publicKey = crypto.createPublicKey({ key: publicKeyDer, format: 'der', type: 'spki' });
    const signatureBytes = Buffer.from(signature, 'base64');
    const verified = crypto.verify(null, Buffer.from(message, 'utf8'), publicKey, signatureBytes);

    if (!verified) {
      return res.status(401).json({ error: 'Layer 2 verification failed.' });
    }

    return res.json({ status: 'GRADE A VERIFIED', sessionToken: crypto.randomUUID() });
  } catch (error) {
    console.error('Grade A verification error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to verify Layer 2 proof.' });
  }
});

// On Vercel, the server is run as a serverless function and should not call listen().
// When running locally (node server.js), start the server normally.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// If this file was executed directly (node server.js), start the listener.
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

export default app;
