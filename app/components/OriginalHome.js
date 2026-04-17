import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Shield,
  Search,
  Menu,
  X,
  User,
  Send,
  CheckCircle,
  ShieldCheck,
  ArrowUpRight,
  Lock,
  Mail,
  Globe,
  FileText,
  Award,
  Layers,
  ExternalLink,
} from 'lucide-react';

const navItems = [
  { label: 'Home', href: '#home' },
  { label: 'Login / Signup', href: '#login' },
  { label: 'Services', href: '#services' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Contact', href: '#contact' },
];

const steps = [
  {
    icon: Send,
    title: 'Request Service',
    description: 'Submit a secure authorization request and let the network verify your intent in real time.',
  },
  {
    icon: CheckCircle,
    title: 'Verified Assignment',
    description: 'The system assigns a trusted execution route and locks authorization with immutable proof.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure Execution',
    description: 'Actions execute only after proof of authorization, reducing risk across every transaction.',
  },
];

const features = [
  {
    icon: Layers,
    title: 'Explicit Authorization',
    description: 'Every operation is wrapped in a permission object that is independent of execution.',
  },
  {
    icon: Shield,
    title: 'Revocable Access',
    description: 'Permissions can be withdrawn instantly, preventing unauthorized continuations.',
  },
  {
    icon: Lock,
    title: 'Time-Scoped Control',
    description: 'Authorization breathes with your session and expires automatically when it should.',
  },
];

const quickLinks = ['Services', 'Pricing', 'Support', 'Status'];
const legalLinks = [
  { label: 'Company Incorporation Details', href: '/legal#incorporation' },
  { label: 'Company Licenses', href: '/legal#licence' },
];

const OriginalHome = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [active, setActive] = useState('Home');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 40);
    };

    window.addEventListener('scroll', handleScroll);
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleNavClick = (item) => {
    setActive(item.label);
    setMobileOpen(false);
    if (item.href.startsWith('#')) {
      const element = document.querySelector(item.href);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  return (
    <div className="app-shell">
      <div className="hexagon-background" />
      <div className="background-glow" />
      <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="header-inner">
          <div className="brand-label">NINJASERVERS</div>
          <nav className="desktop-nav">
            {navItems.map((item) => (
              <button
                key={item.label}
                className={`nav-link ${active === item.label ? 'active' : ''}`}
                onClick={() => handleNavClick(item)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </nav>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button className="icon-button" type="button" onClick={() => handleNavClick(navItems[1])}>
              <User size={18} />
            </button>
            <button className="icon-button" type="button" onClick={() => setMobileOpen((open) => !open)}>
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.18 }}
            className="mobile-nav"
          >
            {navItems.map((item) => (
              <button
                key={item.label}
                className="nav-button"
                type="button"
                onClick={() => handleNavClick(item)}
              >
                {item.label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <main className="page-content">
        <section id="home" className="hero-section">
          <div className="hero-grid">
            <div className="hero-copy">
              <span className="hero-eyebrow">NINJASERVERS : AUTH CODE NETWORK</span>
              <h1 className="hero-title">NinjaServers</h1>
              <p className="hero-text">
                A high-security authorization-layer landing experience inspired by the original Ninja Network design.
                Full dark glassmorphism, cyberpunk grid effects, and a signature neon pulse.
              </p>
              <div className="hero-actions">
                <button className="btn-glow-filled" type="button" onClick={() => handleNavClick(navItems[1])}>
                  Launch Access
                </button>
                <button className="btn-outline" type="button" onClick={() => handleNavClick(navItems[3])}>
                  View Pricing
                </button>
              </div>
            </div>

            <div className="glass-panel" style={{ minHeight: 420 }}>
              <div style={{ display: 'flex', gap: 18, flexDirection: 'column', height: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
                  <div>
                    <p style={{ margin: 0, fontSize: 12, letterSpacing: '0.18em', color: 'hsl(var(--muted-foreground))', textTransform: 'uppercase' }}>
                      SYSTEM STATUS
                    </p>
                    <h3 style={{ margin: '10px 0 0', fontSize: '1.55rem', fontFamily: 'Orbitron, sans-serif' }}>
                      Live Network Pulse
                    </h3>
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <span className="icon-button" style={{ width: 40, height: 40 }}><Shield size={16} /></span>
                    <span className="icon-button" style={{ width: 40, height: 40 }}><Search size={16} /></span>
                  </div>
                </div>
                <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 24 }}>
                  <div className="glass-card">
                    <h3>Authorization Layer</h3>
                    <p>Immutable identity checks, proofed execution routes, and active grant control.</p>
                  </div>
                  <div className="glass-card">
                    <h3>Network Ledger</h3>
                    <p>Live node telemetry, transaction health, and secure session preservation.</p>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 20 }}>
                  <div style={{ flex: '1 1 170px' }} className="glass-card">
                    <h4>Node Latency</h4>
                    <p>14ms</p>
                  </div>
                  <div style={{ flex: '1 1 170px' }} className="glass-card">
                    <h4>Consensus</h4>
                    <p>99.998%</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="services">
          <div style={{ marginBottom: 28, maxWidth: 720 }}>
            <h2>Service Flow</h2>
            <p>
              NinjaServers modernizes authorization by making it an independent, verifiable, and revocable state. Each service request is checked, confirmed, and executed only after your proof is bound.
            </p>
          </div>
          <div className="how-grid">
            {steps.map((step) => (
              <div key={step.title} className="feature-card">
                <div className="icon-shell">
                  <step.icon size={20} />
                </div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, color: 'hsl(var(--primary))', fontWeight: 700 }}>
                  <ArrowUpRight size={16} />
                  Learn More
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="section" id="pricing">
          <div style={{ marginBottom: 28, maxWidth: 720 }}>
            <h2>Pricing</h2>
            <p>
              Simple, transparent authorization layers for teams and operators.
            </p>
          </div>
          <div className="card-grid">
            <div className="glass-card">
              <h3>Starter</h3>
              <p>Basic authorization verification and audit trail for small deployments.</p>
              <p style={{ marginTop: 20, fontWeight: 700, color: 'hsl(var(--primary))' }}>Free trial available</p>
            </div>
            <div className="glass-card">
              <h3>Enterprise</h3>
              <p>Full authorization orchestration with dedicated support, SLA, and compliance controls.</p>
              <p style={{ marginTop: 20, fontWeight: 700, color: 'hsl(var(--primary))' }}>Custom pricing</p>
            </div>
          </div>
        </section>

        <section className="section" id="how-it-works">
          <div style={{ marginBottom: 28, maxWidth: 720 }}>
            <h2>How It Works</h2>
            <p>
              Build on a network where authorization is explicit and alive. Every action goes through a layered verification pipeline before it can continue.
            </p>
          </div>
          <div className="why-us-grid">
            {features.map((item) => (
              <div key={item.title} className="feature-card">
                <div className="icon-shell">
                  <item.icon size={20} />
                </div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section" id="login">
          <div style={{ marginBottom: 28, maxWidth: 720 }}>
            <h2>Login / Signup</h2>
            <p>
              Restore native access to your NinjaServers identity and keep your authorization layer connected to the vault. Use this portal to enter the secured network state.
            </p>
          </div>
          <div className="glass-card" style={{ maxWidth: 760, margin: '0 auto' }}>
            <h3 style={{ marginTop: 0 }}>Vault Access</h3>
            <p>
              Authentication and recovery remain available via the existing identity provider flows. Your session state is preserved within the authorization layer.
            </p>
          </div>
        </section>

        <section className="footer-shell" id="contact">
          <div className="footer-grid">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <div className="icon-button" style={{ width: 44, height: 44, borderRadius: 18 }}>
                  <Shield size={20} />
                </div>
                <div>
                  <h3>NINJASERVERS</h3>
                  <p style={{ margin: '8px 0 0', maxWidth: 320 }}>
                    Secure authorization layer architecture for modern independent networks, powered by ninja-grade glassmorphism and trust-first design.
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h4>Quick Links</h4>
              <div className="footer-links">
                {quickLinks.map((item) => (
                  <a key={item} href="#" onClick={(event) => event.preventDefault()}>
                    {item}
                  </a>
                ))}
              </div>
            </div>

            <div>
              <h4>Contact</h4>
              <div className="footer-contact">
                <a href="mailto:support@ninjaservers.com">support@ninjaservers.com</a>
                <a href="#">www.ninjaservers.com</a>
              </div>
            </div>
          </div>

          <div className="footer-base">
            <p>© 2024 NinjaServers. All rights reserved.</p>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
              <a href="#">Privacy</a>
              <a href="#">Terms</a>
            </div>
          </div>
        </section>

        <div className="sticky-copyright">NinjaServers</div>
        <div className="hexagon-floor" />
      </main>
    </div>
  );
};

export default OriginalHome;
