import { upsertVerificationCode } from '../../supabaseClient.js';

export default async function handler(req, res) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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
    const fromEmail = process.env.FROM_EMAIL;
    const fromName = process.env.FROM_NAME;

    if (!brevoApiKey) {
      console.error('Missing environment variable: BREVO_API_KEY');
      return res.status(500).json({ error: 'Server configuration error' });
    }

    // Use Brevo API
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: fromName,
          email: fromEmail,
        },
        to: [{
          email: email,
        }],
        subject: 'Your Crystal Flow Verification Code',
        htmlContent: `<p>Your verification code is: <strong>${code}</strong></p><p>It expires in 10 minutes.</p>`,
        textContent: `Your verification code is: ${code}. It expires in 10 minutes.`,
      }),
    });

    if (!response.ok) {
      const errorData = await response.text();
      throw new Error(`Brevo API error: ${response.status} ${errorData}`);
    }

    if (process.env.NODE_ENV !== 'production') {
      return res.json({ message: 'Verification email sent', dev_otp: code });
    }

    res.json({ message: 'Verification email sent' });
  } catch (error) {
    console.error('Email sending error:', error);
    if (process.env.NODE_ENV !== 'production') {
      console.warn('Brevo send failed in dev mode, returning dev OTP for local testing.');
      return res.json({
        message: 'Failed to send email via Brevo, use local OTP instead.',
        dev_otp: code,
        warning: error?.message || String(error),
      });
    }
    res.status(500).json({
      error: 'Failed to send email',
      detail: error?.message || String(error),
      stack: error?.stack
    });
  }
}
