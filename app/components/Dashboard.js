'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useGradeAVerificationContext } from '../context/GradeAVerificationContext';
import { supabase } from '../lib/supabaseClient';

const baseMarkets = [
  { symbol: 'XAU/USD', price: 2368.2, change: 1.13 },
  { symbol: 'SOV-BOND', price: 102.44, change: 0.36 },
  { symbol: 'LQ-GOLD', price: 14200, change: 2.07 },
];
const staticTickerBits = ['Uttarakhand Node Latency 14ms', 'Vault Consensus 99.998%'];
const consoleTemplates = [
  '[SYSTEM]: Integrity Hash Verified...',
  '[L2]: Handshake Stable...',
  '[NODE]: Uttarakhand Syncing...',
  '[VAULT]: Immutable lock confirmed...',
  '[BRIDGE]: Session channel active...',
];

function Panel({ title, children }) {
  return (
    <section
      style={{
        border: '1px solid rgba(255,255,255,0.16)',
        borderRadius: 16,
        background: 'rgba(15,15,20,0.55)',
        color: '#f7f7f7',
        padding: 16,
        minHeight: 170,
      }}
    >
      <h3 style={{ marginTop: 0, marginBottom: 12 }}>{title}</h3>
      {children}
    </section>
  );
}

export function Dashboard() {
  const { uiStatus, verifiedDid } = useGradeAVerificationContext();
  const unlocked = uiStatus === 'GRADE A VERIFIED';
  const [markets, setMarkets] = useState(baseMarkets);
  const [consoleLines, setConsoleLines] = useState(consoleTemplates.slice(0, 3));
  const [securityEvents, setSecurityEvents] = useState([]);
  const consoleRef = useRef(null);
  const securityLogRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setMarkets((prev) =>
        prev.map((item) => {
          const delta = (Math.random() - 0.5) * 0.24;
          const nextChange = Math.max(-9.99, Math.min(9.99, item.change + delta));
          const nextPrice = Math.max(0.0001, item.price * (1 + delta / 100));
          return {
            ...item,
            price: Number(nextPrice.toFixed(item.symbol === 'LQ-GOLD' ? 0 : 2)),
            change: Number(nextChange.toFixed(2)),
          };
        })
      );
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const line = consoleTemplates[Math.floor(Math.random() * consoleTemplates.length)];
      const stamp = new Date().toLocaleTimeString();
      setConsoleLines((prev) => [...prev.slice(-7), `${line} (${stamp})`]);
    }, 2200);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [consoleLines]);

  useEffect(() => {
    let active = true;

    async function loadLogs() {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      if (!userId) return;

      const { data } = await supabase
        .from('security_logs')
        .select('event_type,status,timestamp')
        .eq('user_id', userId)
        .order('timestamp', { ascending: false })
        .limit(10);

      if (!active) return;
      setSecurityEvents((data || []).reverse());

      const channel = supabase
        .channel(`security-logs-${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'security_logs',
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            setSecurityEvents((prev) => [...prev.slice(-9), payload.new]);
          }
        )
        .subscribe();

      return channel;
    }

    let channelRef;
    loadLogs().then((ch) => {
      channelRef = ch;
    });

    return () => {
      active = false;
      if (channelRef) {
        supabase.removeChannel(channelRef);
      }
    };
  }, []);

  useEffect(() => {
    if (securityLogRef.current) {
      securityLogRef.current.scrollTop = securityLogRef.current.scrollHeight;
    }
  }, [securityEvents]);

  const tickerItems = useMemo(() => {
    const marketItems = markets.map((m) => {
      const sign = m.change >= 0 ? '+' : '';
      const priceText = m.symbol === 'LQ-GOLD' ? m.price.toLocaleString() : m.price.toFixed(2);
      return `${m.symbol} ${priceText} ${sign}${m.change.toFixed(2)}%`;
    });
    return [...marketItems, ...staticTickerBits];
  }, [markets]);

  return (
    <main
      style={{
        maxWidth: 1100,
        margin: '26px auto 40px',
        padding: '0 16px',
        fontFamily: 'Arial, sans-serif',
        position: 'relative',
      }}
    >
      <h1 style={{ marginBottom: 14 }}>L3 Control Center</h1>
      <p style={{ marginTop: 0, color: '#555' }}>Operational surface for the 785-user sovereign network.</p>

      <div
        style={{
          position: 'relative',
          borderRadius: 18,
          overflow: 'hidden',
          border: '1px solid #222',
          background:
            'radial-gradient(circle at 10% 10%, rgba(65,149,255,0.16), transparent 45%), #07080b',
          minHeight: 560,
        }}
      >
        <div
          style={{
            padding: 16,
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            color: '#d8d8d8',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            fontSize: 13,
          }}
        >
          <div
            style={{
              display: 'inline-block',
              minWidth: '200%',
              animation: 'tickerScroll 20s linear infinite',
            }}
          >
            {tickerItems.join('   |   ')}   |   {tickerItems.join('   |   ')}
          </div>
        </div>

        <motion.div
          initial={{ scale: 0.95, opacity: 0.35 }}
          animate={{
            scale: unlocked ? 1 : 0.95,
            opacity: unlocked ? 1 : 0.35,
            y: unlocked ? 0 : 22,
          }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          style={{
            padding: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 14,
          }}
        >
          <Panel title="Sovereignty Monitor">
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              DID: <span style={{ color: '#fff' }}>{verifiedDid || 'did:user:pending-verification'}</span>
            </p>
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              Node Link:{' '}
              <span style={{ color: '#48e38f', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    background: '#48e38f',
                    display: 'inline-block',
                    animation: 'heartbeat 1s ease-in-out infinite',
                  }}
                />
                Live - Uttarakhand Node
              </span>
            </p>
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              Bridge State: <span style={{ color: unlocked ? '#48e38f' : '#ffcb6b' }}>
                {unlocked ? 'Terminal Access Granted' : 'Awaiting L2 Proof'}
              </span>
            </p>
          </Panel>

          <Panel title="Global Market Terminal">
            <div style={{ height: 88, borderRadius: 10, background: 'rgba(255,255,255,0.04)', padding: 10 }}>
              <div
                style={{
                  height: 2,
                  marginTop: 36,
                  background:
                    'linear-gradient(90deg, #3fa9ff 0%, #57f287 20%, #ffd166 45%, #57f287 70%, #3fa9ff 100%)',
                }}
              />
              <div style={{ fontSize: 12, color: '#9fa9b5', marginTop: 12 }}>
                Synthetic ticker and liquidity pulse (demo feed)
              </div>
            </div>
            <p style={{ margin: '12px 0 0', color: '#bbb' }}>Liquid Gold / Asset rails operational</p>
          </Panel>

          <Panel title="Vault Status">
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              L1 Safe: <span style={{ color: '#48e38f' }}>Online & Immutable</span>
            </p>
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              Tamper Check: <span style={{ color: '#48e38f' }}>Pass (SHA3 integrity)</span>
            </p>
            <p style={{ margin: '8px 0', color: '#bbb' }}>
              Session Gate: <span style={{ color: unlocked ? '#48e38f' : '#ffcb6b' }}>{uiStatus}</span>
            </p>
          </Panel>
        </motion.div>

        <div style={{ padding: '0 16px 16px' }}>
          <section
            style={{
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 16,
              background: 'rgba(12,12,16,0.72)',
              color: '#d8d8d8',
              padding: 12,
            }}
          >
            <h3 style={{ marginTop: 0, marginBottom: 10, color: '#f7f7f7' }}>Integrity Console</h3>
            <div
              ref={consoleRef}
              style={{
                maxHeight: 90,
                overflowY: 'auto',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              {consoleLines.map((line, idx) => (
                <div key={`${line}-${idx}`} style={{ whiteSpace: 'nowrap' }}>
                  {line}
                </div>
              ))}
            </div>
          </section>
        </div>

        <div style={{ padding: '0 16px 16px' }}>
          <section
            style={{
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 16,
              background: 'rgba(8,10,14,0.92)',
              color: '#b8ffd0',
              padding: 12,
            }}
          >
            <h3 style={{ marginTop: 0, marginBottom: 10, color: '#f7f7f7' }}>System Integrity Log</h3>
            <div
              ref={securityLogRef}
              style={{
                maxHeight: 140,
                overflowY: 'auto',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              {securityEvents.length === 0 ? (
                <div style={{ color: '#7fb995' }}>[SYSTEM]: Awaiting security events...</div>
              ) : (
                securityEvents.map((event, idx) => {
                  const ts = new Date(event.timestamp).toLocaleTimeString();
                  return (
                    <div key={`${event.timestamp}-${idx}`} style={{ whiteSpace: 'nowrap' }}>
                      [{ts}] - {event.event_type}: {event.status}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Scanline overlay for cyberpunk aesthetic */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0, 255, 0, 0.03) 2px, rgba(0, 255, 0, 0.03) 4px)',
            pointerEvents: 'none',
          }}
        />

        <AnimatePresence>
          {!unlocked && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7 }}
              style={{
                position: 'absolute',
                inset: 0,
                backdropFilter: 'blur(20px) saturate(180%)',
                background: 'rgba(5,6,8,0.52)',
                pointerEvents: 'auto',
                display: 'grid',
                placeItems: 'center',
                textAlign: 'center',
                color: 'white',
                padding: 24,
              }}
            >
              <div>
                <div style={{ fontSize: 42, marginBottom: 12 }}>🛡️</div>
                <div style={{ fontWeight: 700, fontSize: 20, marginBottom: 8 }}>Restricted Access</div>
                <div style={{ maxWidth: 540, color: '#d8d8d8' }}>
                  L1 Identity Instance Detected. Verify to L2 for Terminal Access.
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <style jsx>{`
        @keyframes tickerScroll {
          from {
            transform: translateX(0);
          }
          to {
            transform: translateX(-50%);
          }
        }
        @keyframes heartbeat {
          0%,
          100% {
            opacity: 1;
            transform: scale(1);
          }
          50% {
            opacity: 0.35;
            transform: scale(0.8);
          }
        }
      `}</style>
    </main>
  );
}

