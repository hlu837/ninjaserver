'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../lib/supabaseClient';
import { importSovereignKey, restoreSovereignIdentityFromMnemonic, saveKeysToIndexedDB } from '../lib/crypto/keyManager';

export default function RecoveryPage() {
  const [email, setEmail] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user?.email || '');
    });
  }, []);

  const handleMnemonicRestore = async () => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const keys = await restoreSovereignIdentityFromMnemonic(mnemonic);
      await saveKeysToIndexedDB(keys);
      setMessage('Identity restored successfully. Redirecting to home...');
      setTimeout(() => router.push('/'), 1200);
    } catch (err) {
      setError(err?.message || 'Failed to restore from recovery phrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const text = await file.text();
      const keys = await importSovereignKey(text);
      await saveKeysToIndexedDB(keys);
      setMessage('Backup restored successfully. Redirecting to home...');
      setTimeout(() => router.push('/'), 1200);
    } catch (err) {
      setError(err?.message || 'Failed to import backup file.');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl space-y-8 rounded-3xl border border-slate-800 bg-slate-900/95 p-10 shadow-2xl shadow-slate-900/20">
        <div className="space-y-4">
          <div className="rounded-3xl border border-slate-800 bg-slate-950/50 p-8">
            <p className="text-sm uppercase tracking-[0.2em] text-sky-400">Account recovery</p>
            <h1 className="mt-4 text-4xl font-semibold text-white">Restore your Crystal Flow identity</h1>
            <p className="mt-3 text-slate-300 leading-7">
              We found your email{email ? ` (${email})` : ''}, but your local vault is empty.
              To prove ownership, restore your sovereign keys using your 12-word recovery phrase
              or upload your backup `.txt` file.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-slate-800 bg-slate-950/80 p-6">
              <h2 className="text-2xl font-semibold text-white">Restore from recovery phrase</h2>
              <p className="mt-2 text-slate-400">Enter the 12 words from your recovery phrase.</p>
              <textarea
                value={mnemonic}
                onChange={(event) => setMnemonic(event.target.value)}
                rows={5}
                placeholder="word1 word2 word3 ..."
                className="mt-4 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm text-slate-100 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
              <button
                type="button"
                onClick={handleMnemonicRestore}
                disabled={busy || !mnemonic.trim()}
                className="mt-4 inline-flex items-center justify-center rounded-full bg-sky-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? 'Restoring…' : 'Restore keys'}
              </button>
            </section>

            <section className="rounded-3xl border border-slate-800 bg-slate-950/80 p-6">
              <h2 className="text-2xl font-semibold text-white">Upload backup file</h2>
              <p className="mt-2 text-slate-400">Upload your exported `crystal-flow-identity-backup.txt` file.</p>
              <label className="mt-6 inline-flex cursor-pointer items-center justify-center rounded-3xl border border-dashed border-slate-700 px-5 py-4 text-sm text-slate-200 transition hover:border-slate-500 hover:bg-slate-900/80">
                <input type="file" accept=".txt" className="hidden" onChange={handleFileUpload} />
                Choose backup file
              </label>
              <p className="mt-3 text-xs text-slate-500">This only restores your local vault; your account stays signed in.</p>
            </section>
          </div>

          {(message || error) && (
            <div className={`rounded-3xl border p-4 ${error ? 'border-red-500 bg-red-950/80 text-red-300' : 'border-emerald-500 bg-emerald-950/80 text-emerald-200'}`}>
              {error || message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="rounded-full border border-slate-700 bg-slate-800 px-6 py-3 text-sm font-medium text-white hover:border-slate-600 hover:bg-slate-700"
            >
              Return to home
            </Link>
            <span className="text-sm text-slate-500">If you still cannot recover, use the backup file or contact support.</span>
          </div>
        </div>
      </div>
    </main>
  );
}
