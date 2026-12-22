import {
  ArrowRightOutlined,
  CarOutlined,
  CheckCircleFilled,
  ControlOutlined,
  EnvironmentOutlined,
  RadarChartOutlined,
  SafetyCertificateOutlined,
  StarFilled,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PreferenceControls } from '../components/PreferenceControls';

const LANDING_SPLASH_KEY = 'transit_pro_splash_v1';

interface StatChipSpec {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface RoleCardSpec {
  id: string;
  roleQuery: 'admin' | 'driver' | 'parent';
  title: string;
  badge: string;
  accent: string;
  softBg: string;
  description: string;
  highlights: Array<{ id: string; text: string }>;
  ctaLabel: string;
  icon: React.ReactNode;
}

interface StatusBadgeSpec {
  id: string;
  label: string;
  color: string;
}

const STAT_CHIPS: StatChipSpec[] = [
  { id: 'stat-ontime', label: '99% On-Time', icon: <ThunderboltOutlined /> },
  { id: 'stat-rating', label: '4.9 Rating', icon: <StarFilled /> },
  { id: 'stat-routes', label: '50+ Routes', icon: <EnvironmentOutlined /> },
];

const STATUS_BADGES: StatusBadgeSpec[] = [
  { id: 'status-delay', label: 'Minor Delays Tracked', color: '#F59E0B' },
  { id: 'status-sos', label: 'SOS & Critical Alerts', color: '#EF4444' },
  { id: 'status-offline', label: 'Offline Bus Sync', color: '#64748B' },
];

const ROLE_CARDS: RoleCardSpec[] = [
  {
    id: 'role-admin',
    roleQuery: 'admin',
    title: 'Admin Control',
    badge: 'ADMIN',
    accent: '#2563EB',
    softBg: 'rgba(37, 99, 235, 0.1)',
    description:
      'Command route optimization, fleet dispatch, cabin seat allocation, and live telemetry.',
    highlights: [
      { id: 'adm-1', text: 'Route optimization & A/B distance saved' },
      { id: 'adm-2', text: 'Fleet dispatch & live bus capacity' },
      { id: 'adm-3', text: 'Live telemetry & fee reports' },
    ],
    ctaLabel: 'Sign In as Admin',
    icon: <ControlOutlined />,
  },
  {
    id: 'role-driver',
    roleQuery: 'driver',
    title: 'Driver Live GPS',
    badge: 'DRIVER',
    accent: '#06B6D4',
    softBg: 'rgba(6, 182, 212, 0.12)',
    description:
      'Turn-by-turn route guidance, instant student boarding check-in, and safety speed alerts.',
    highlights: [
      { id: 'drv-1', text: 'Turn-by-turn routing & stop checklist' },
      { id: 'drv-2', text: 'QR & one-tap student check-in' },
      { id: 'drv-3', text: 'Safety alerts & offline GPS queue' },
    ],
    ctaLabel: 'Sign In as Driver',
    icon: <CarOutlined />,
  },
  {
    id: 'role-parent',
    roleQuery: 'parent',
    title: 'Parent Notifications',
    badge: 'PARENT',
    accent: '#10B981',
    softBg: 'rgba(16, 185, 129, 0.12)',
    description:
      'Live ETA notifications, dedicated bus location tracking, and direct skip-pickup updates.',
    highlights: [
      { id: 'par-1', text: 'Live ETA alerts & >5 min delay notices' },
      { id: 'par-2', text: 'Child-scoped live bus tracking' },
      { id: 'par-3', text: 'Direct skip-pickup & digital receipts' },
    ],
    ctaLabel: 'Sign In as Parent',
    icon: <TeamOutlined />,
  },
];

const NAV_LINKS = [
  { id: 'overview', label: 'Overview' },
  { id: 'live-tracking', label: 'Live Tracking' },
  { id: 'roles', label: 'Roles' },
];

function hasPlayedSplashThisSession(): boolean {
  try {
    return window.sessionStorage.getItem(LANDING_SPLASH_KEY) === '1';
  } catch {
    return false;
  }
}

function markSplashPlayed(): void {
  try {
    window.sessionStorage.setItem(LANDING_SPLASH_KEY, '1');
  } catch {
    // Ignore restricted sessionStorage contexts
  }
}

export const LandingPage = memo(function LandingPage() {
  const navigate = useNavigate();

  const [wipeStage, setWipeStage] = useState<'hold' | 'wiping' | 'done'>(() =>
    hasPlayedSplashThisSession() ? 'done' : 'hold',
  );
  const [rolesRevealed, setRolesRevealed] = useState<boolean>(
    () => typeof IntersectionObserver === 'undefined',
  );

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const rolesSectionRef = useRef<HTMLElement | null>(null);
  const timersRef = useRef<number[]>([]);

  // Part 1: Full-screen Royal Blue Splash Curtain Wipe (0.0s - 1.4s, once per session)
  useEffect(() => {
    if (wipeStage === 'done') {
      return undefined;
    }

    const holdTimer = window.setTimeout(() => {
      setWipeStage('wiping');
    }, 840);

    const doneTimer = window.setTimeout(() => {
      markSplashPlayed();
      setWipeStage('done');
    }, 1400);

    timersRef.current = [holdTimer, doneTimer];

    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, [wipeStage]);

  // Part 2: Scroll-linked horizontal bus translation & clockwise wheel spin
  useEffect(() => {
    const heroEl = heroSectionRef.current;
    if (!heroEl) {
      return undefined;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      heroEl.style.setProperty('--bus-progress', '0');
      return undefined;
    }

    let rafId: number | null = null;

    const updateBusDrive = () => {
      rafId = null;
      const el = heroSectionRef.current;
      if (!el) return;
      const heroHeight = Math.max(el.offsetHeight, window.innerHeight || 720);
      const maxScroll = Math.max(heroHeight * 0.72, 320);
      const clamped = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      el.style.setProperty('--bus-progress', clamped.toFixed(4));
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateBusDrive);
      }
    };

    updateBusDrive();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  // Part 3: Smooth IntersectionObserver entrance for Role Cards
  useEffect(() => {
    const node = rolesSectionRef.current;
    if (!node || rolesRevealed || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setRolesRevealed(true);
            observer.disconnect();
          }
        });
      },
      { threshold: 0.14 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [rolesRevealed]);

  const handleSkipCurtain = useCallback(() => {
    markSplashPlayed();
    setWipeStage('wiping');
  }, []);

  const handleScrollTo = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  return (
    <div className="landing-page">
      {/* Part 1: Royal Blue Gradient Full-Screen Splash Wipe (0.0s - 1.4s) */}
      {wipeStage !== 'done' && (
        <div
          className={`landing-splash-curtain${
            wipeStage === 'wiping' ? ' is-wiping' : ''
          }`}
          aria-hidden={wipeStage === 'wiping'}
        >
          <div className="landing-splash-inner">
            <div className="landing-splash-logo">
              <SafetyCertificateOutlined />
            </div>
            <span className="landing-splash-title">TRANSIT PRO</span>
            <span className="landing-splash-ring" aria-hidden="true" />
          </div>
          <button
            type="button"
            className="landing-splash-skip"
            onClick={handleSkipCurtain}
          >
            Skip
          </button>
        </div>
      )}

      {/* Sticky Top Navbar */}
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a
            href="#overview"
            className="landing-brand"
            onClick={(e) => {
              e.preventDefault();
              handleScrollTo('overview');
            }}
          >
            <span className="landing-brand-mark">
              <SafetyCertificateOutlined />
            </span>
            <span className="landing-brand-name">TRANSIT PRO</span>
          </a>

          <nav className="landing-nav-links" aria-label="Landing navigation">
            {NAV_LINKS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="landing-nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  handleScrollTo(item.id);
                }}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="landing-nav-actions">
            <PreferenceControls compact />
            <Link to="/login" className="landing-nav-signin-pill">
              Sign In
            </Link>
          </div>
        </div>
      </header>

      {/* Part 2: 100vh Editorial Hero Section */}
      <section id="overview" ref={heroSectionRef} className="landing-hero">
        <div className="landing-hero-inner">
          {/* Oversized Dark-Navy Display Background Typography */}
          <div className="landing-hero-bg-type" aria-hidden="true">
            <span className="landing-bg-word-top">TRANSIT</span>
            <span className="landing-bg-word-bottom">SCHOOL NETWORK</span>
          </div>

          {/* Centered Floating Live Route Accent Card */}
          <div className="landing-hero-bus-zone">
            <div className="landing-hero-map-card">
              <div className="landing-map-card-head">
                <span className="landing-map-dot-live" />
                <span className="landing-map-bus-code">BUS-101 · Route A</span>
                <span className="landing-map-eta-pill">ETA 4m</span>
              </div>
              <div className="landing-map-card-route">
                <span>HSR Depot</span>
                <span className="landing-map-route-line" aria-hidden="true" />
                <span>Main Campus</span>
              </div>
            </div>
          </div>

          {/* Left Column CTA Stack & 3 Stat Chips + Live Telemetry Track Strip */}
          <div className="landing-hero-bottom-grid">
            <div className="landing-hero-content">
              <span className="landing-eyebrow-pill">
                <RadarChartOutlined />
                <span>Zero-Emission Campus Fleet</span>
              </span>

              <p className="landing-hero-tagline">
                Intelligent pickup-and-drop routing, real-time ETA telemetry,
                and verified parent peace of mind for modern schools.
              </p>

              <div className="landing-hero-cta-row">
                <button
                  type="button"
                  className="landing-primary-pill"
                  onClick={() => navigate('/login')}
                >
                  <span>Sign In to Portal</span>
                  <ArrowRightOutlined />
                </button>
              </div>

              <div className="landing-stat-chips">
                {STAT_CHIPS.map((chip) => (
                  <span key={chip.id} className="landing-stat-chip">
                    <span className="landing-stat-chip-icon">{chip.icon}</span>
                    <span>{chip.label}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Subtle Scroll-Linked Route Track Card (#live-tracking anchor) */}
            <div id="live-tracking" className="landing-live-strip">
              <div className="landing-live-strip-head">
                <span className="landing-live-kicker">LIVE ROUTE TELEMETRY</span>
                <span className="landing-live-hint">
                  Scroll-synced route telemetry progress
                </span>
              </div>
              <div className="landing-live-track-bar">
                <div className="landing-live-track-fill" />
              </div>
              <div className="landing-status-chips-row">
                {STATUS_BADGES.map((badge) => (
                  <span key={badge.id} className="landing-status-badge">
                    <i
                      className="landing-status-dot"
                      style={{ background: badge.color }}
                      aria-hidden="true"
                    />
                    <span>{badge.label}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Part 3: Statement Banner & 3-Column Colour-Coded Role Cards */}
      <section className="landing-part3">
        <div className="landing-statement-banner">
          <div className="landing-statement-inner">
            <blockquote className="landing-statement-quote">
              “We move your students with care, speed, and smart tracking —
              trusted by schools and parents every day.”
            </blockquote>
          </div>
        </div>

        <section
          id="roles"
          ref={rolesSectionRef}
          className={`landing-roles-section${rolesRevealed ? ' is-revealed' : ''}`}
        >
          <div className="landing-roles-inner">
            <div className="landing-roles-header">
              <span className="landing-roles-kicker">ROLE-BASED ACCESS</span>
              <h2 className="landing-roles-title">
                Choose your dedicated portal
              </h2>
            </div>

            <div className="landing-roles-grid">
              {ROLE_CARDS.map((card, idx) => (
                <article
                  key={card.id}
                  className="landing-role-card"
                  style={
                    {
                      '--card-accent': card.accent,
                      '--card-soft-bg': card.softBg,
                      transitionDelay: `${idx * 85}ms`,
                    } as React.CSSProperties
                  }
                >
                  <div className="landing-role-card-top">
                    <span className="landing-role-badge">{card.badge}</span>
                    <span className="landing-role-icon">{card.icon}</span>
                  </div>

                  <h3 className="landing-role-title">{card.title}</h3>
                  <p className="landing-role-desc">{card.description}</p>

                  <ul className="landing-role-list">
                    {card.highlights.map((bullet) => (
                      <li key={bullet.id}>
                        <CheckCircleFilled
                          style={{ color: card.accent, flexShrink: 0 }}
                        />
                        <span>{bullet.text}</span>
                      </li>
                    ))}
                  </ul>

                  <Link
                    to={`/login?role=${card.roleQuery}`}
                    className="landing-role-cta"
                  >
                    <span>{card.ctaLabel}</span>
                    <ArrowRightOutlined />
                  </Link>
                </article>
              ))}
            </div>

            <div className="landing-closing-bar">
              <span>Vidya Niketan Public School · Smart School Transport</span>
              <Link to="/login" className="landing-closing-link">
                Go to Sign In <ArrowRightOutlined />
              </Link>
            </div>
          </div>
        </section>
      </section>
    </div>
  );
});
