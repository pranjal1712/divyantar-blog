import React, {useState} from 'react';
import {BRAND_NAME} from '../../../config/brand';
import {CLIENT_PILLARS} from '../../lib/pillars';
import {useThemeMode} from '../../lib/theme';
import type {PillarKey, PillarRatingsMap} from '../../types/compass';
import {useConsoleAuth} from '../console/ConsoleLayout';
import {
  CompassShareCard,
  CompassTimeRibbonArt,
  EditorialInsightCard,
  GuideSignatureLine,
  InkDivider,
  PillarCompassRadar,
  SanganeriEmptyState,
  SeasonRibbon,
  SundialTodayLine,
} from '../compass/InkDaylightPrimitives';
import {Icon, LogoSvg, SvgSprites} from '../SvgSprites';

const BASE_PALETTE = [
  {name: 'Handmade Paper', token: '--bg', hex: '#F6F1E7', note: 'Daylight canvas with subtle paper grain'},
  {name: 'Raised Rag Paper', token: '--card', hex: '#FBF8F1', note: 'Card and editorial sheet surface'},
  {name: 'Warm Linen Rail', token: '--rail', hex: '#EFE8D9', note: 'Sidebar & quiet contrast cards'},
  {name: 'Deep Indigo Ink', token: '--ink', hex: '#1F2A44', note: '12.1:1 on paper · primary ink & actions'},
  {name: 'Muted Ink', token: '--mut', hex: '#52586A', note: '7.1:1 on paper · secondary copy'},
  {name: 'Dusk Charcoal', token: 'html.dusk --bg', hex: '#1C1A17', note: 'Optional dark mode · never navy/purple'},
];

const PIGMENT_NAMES: Record<PillarKey, string> = {
  dharma: 'Indigo',
  artha: 'Turmeric',
  kama: 'Rose Madder',
  moksha: 'Ash-Sky',
  swasthya: 'Neem Leaf',
};

export const DesignSystemPage: React.FC = () => {
  const {authReady, canAccess} = useConsoleAuth();
  const {mode, toggleMode} = useThemeMode();
  const [sampleRatings, setSampleRatings] = useState<PillarRatingsMap>({
    dharma: 4,
    artha: 2,
    kama: 4,
    moksha: 3,
    swasthya: 3,
  });
  const [copiedMsg, setCopiedMsg] = useState('');

  if (!authReady) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--bg)',
          color: 'var(--mut)',
          fontSize: '14px',
        }}
      >
        Loading design system…
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--bg)',
          padding: '24px',
        }}
      >
        <div className="card" style={{maxWidth: '420px', width: '100%'}}>
          <div className="lbl2">Divyantar Design System</div>
          <h1 className="big" style={{marginTop: '6px'}}>
            Admin or guide access required
          </h1>
          <p className="cs" style={{marginTop: '8px'}}>
            Sign in with a guide or admin account to view the Ink &amp; Daylight token and component
            reference.
          </p>
          <a href="/" className="btn" style={{marginTop: '16px', textDecoration: 'none'}}>
            Return to app
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: 'var(--bg)',
        backgroundImage: 'var(--paper-grain)',
        color: 'var(--ink)',
        overflowY: 'auto',
        height: '100vh',
      }}
    >
      <SvgSprites />

      {/* Top Editorial Bar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          backgroundColor: 'var(--bg-elevated)',
          borderBottom: '1px solid var(--line)',
          padding: '16px 24px',
        }}
      >
        <div
          style={{
            maxWidth: '1080px',
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{display: 'flex', alignItems: 'center', gap: '12px'}}>
            <div style={{width: '38px', height: '38px', color: 'var(--ink)'}}>
              <LogoSvg />
            </div>
            <div>
              <div className="lbl2" style={{margin: 0}}>
                Visual Identity · Apni Disha
              </div>
              <h1 className="big" style={{margin: 0, fontSize: '22px'}}>
                {BRAND_NAME} — Ink &amp; Daylight
              </h1>
            </div>
          </div>

          <div style={{display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap'}}>
            <button
              type="button"
              onClick={toggleMode}
              data-testid="design-system-theme-toggle"
              className="btn soft"
              style={{
                width: 'auto',
                minHeight: '44px',
                padding: '8px 14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13.5px',
              }}
            >
              <Icon name={mode === 'dusk' ? 'sun' : 'dusk'} />
              <span>{mode === 'dusk' ? 'Switch to Daylight (#F6F1E7)' : 'Switch to Dusk (#1C1A17)'}</span>
            </button>
            <a
              href="/console"
              className="lnk"
              style={{textDecoration: 'underline', fontSize: '13.5px'}}
            >
              ← Ops Console
            </a>
            <a href="/" className="lnk" style={{textDecoration: 'underline', fontSize: '13.5px'}}>
              Member App
            </a>
          </div>
        </div>
      </header>

      <main
        style={{
          maxWidth: '1080px',
          margin: '0 auto',
          padding: '28px 24px 64px',
          display: 'grid',
          gap: '28px',
        }}
      >
        {/* 1. Principles & Palette */}
        <section style={{display: 'grid', gap: '14px'}}>
          <div>
            <div className="lbl2">01 · Color &amp; Surface System</div>
            <h2 className="big" style={{marginTop: '4px'}}>
              Handmade paper, deep indigo ink, warm charcoal dusk
            </h2>
            <p className="cs" style={{maxWidth: '66ch'}}>
              Zero navy/purple starfields, zero gold-on-navy, zero glowing orbs. All body text meets
              WCAG AA contrast (&gt;= 4.5:1) in both Daylight and Dusk.
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: '12px',
            }}
          >
            {BASE_PALETTE.map((swatch) => (
              <div key={swatch.name} className="card" style={{padding: '14px', display: 'grid', gap: '8px'}}>
                <div
                  style={{
                    height: '52px',
                    borderRadius: '10px',
                    background: swatch.hex,
                    border: '1px solid var(--line-strong)',
                  }}
                />
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                  <b style={{fontSize: '14.5px'}}>{swatch.name}</b>
                  <code className="tnum" style={{fontSize: '12px', color: 'var(--mut)'}}>
                    {swatch.hex}
                  </code>
                </div>
                <div style={{fontSize: '12.5px', color: 'var(--mut)', lineHeight: 1.45}}>
                  {swatch.note}
                </div>
              </div>
            ))}
          </div>

          {/* 5 Muted Indian Natural Pigments */}
          <div className="card">
            <div className="lbl2">Five Life Pillars · Indian Natural Pigments</div>
            <p className="cs" style={{marginTop: '4px'}}>
              Used strictly as thin accents, top hairlines, quiet tags, and 90-day timeline bands —
              never large saturated fills.
            </p>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                gap: '10px',
                marginTop: '14px',
              }}
            >
              {CLIENT_PILLARS.map((p) => (
                <div
                  key={p.key}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--line)',
                    borderTop: `3px solid ${p.color}`,
                    background: 'var(--bg)',
                    display: 'grid',
                    gap: '4px',
                  }}
                >
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                    <b style={{fontSize: '14.5px'}}>{p.name_en}</b>
                    <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
                      {PIGMENT_NAMES[p.key]}
                    </span>
                  </div>
                  <code className="tnum" style={{fontSize: '12px', color: p.color, fontWeight: 600}}>
                    {p.color}
                  </code>
                  <div style={{fontSize: '12px', color: 'var(--mut)'}}>{p.subtitle_en}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <InkDivider label="Typography" />

        {/* 2. Typography Specimens */}
        <section style={{display: 'grid', gap: '14px'}}>
          <div className="card" style={{display: 'grid', gap: '16px'}}>
            <div className="lbl2">02 · Editorial Serif, Humanist Sans &amp; Devanagari Pairing</div>
            <div>
              <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                Headline · Fraunces (opsz, 500) · text-wrap: balance
              </div>
              <div
                style={{
                  fontFamily: 'var(--serif)',
                  fontSize: '34px',
                  lineHeight: 1.18,
                  letterSpacing: '-0.015em',
                  marginTop: '4px',
                }}
              >
                A quieter pace for clearer decisions.
              </div>
            </div>

            <div style={{borderTop: '1px solid var(--line)', paddingTop: '14px'}}>
              <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                Devanagari Headline &amp; Body · Tiro Devanagari Hindi + Noto Sans Devanagari
              </div>
              <div
                style={{
                  fontFamily: 'var(--serif)',
                  fontSize: '26px',
                  lineHeight: 1.35,
                  marginTop: '6px',
                }}
              >
                दिव्यान्तर — आपके अगले कदम के लिए शांत, व्यावहारिक दिशा।
              </div>
              <p className="cs" style={{color: 'var(--ink)', fontSize: '16px', marginTop: '6px'}}>
                ज्योतिषीय समय-चक्र और आपके साप्ताहिक अनुभव को मिलाकर सरल, स्पष्ट मार्गदर्शन।
              </p>
            </div>

            <div style={{borderTop: '1px solid var(--line)', paddingTop: '14px'}}>
              <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                Body · Source Sans 3 (16px / 1.65) &amp; Tabular Numerals
              </div>
              <p style={{fontSize: '16px', lineHeight: 1.65, maxWidth: '64ch', marginTop: '4px'}}>
                Your current main period favours patient skill-building and clean agreements over
                rushed commitments. Keep one steady anchor this week rather than starting three new
                tracks at once.
              </p>
              <div
                className="tnum"
                style={{
                  marginTop: '10px',
                  display: 'flex',
                  gap: '18px',
                  flexWrap: 'wrap',
                  fontSize: '14px',
                  color: 'var(--mut)',
                }}
              >
                <span>01 / 05 / 2026</span>
                <span>10:30 – 11:45 IST</span>
                <span>24.18° Lahiri</span>
                <span>4/5 · High (82%)</span>
              </div>
            </div>
          </div>
        </section>

        <InkDivider label="Signature Motif" />

        {/* 3. Compass Motif, Dividers & Sanganeri Empty State */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '16px',
          }}
        >
          <div className="card" style={{display: 'grid', gap: '12px'}}>
            <div className="lbl2">03 · Line-Drawn Compass &amp; Time Ribbon</div>
            <CompassTimeRibbonArt />
            <p className="cs" style={{margin: 0}}>
              Hand-inked compass lines and sundial ticks replace zodiac wheels, stars, and crescent
              moons across the entire product.
            </p>
          </div>

          <SanganeriEmptyState
            title="Sanganeri micro-pattern (empty states only)"
            subtitle="Reserved exclusively for calm empty states so active guidance cards remain crisp, quiet, and readable."
          />
        </section>

        <InkDivider label="Signature Components" />

        {/* 4. Live Interactive Signature Components */}
        <section style={{display: 'grid', gap: '16px'}}>
          <div className="lbl2">04 · Signature Ink &amp; Daylight Components</div>

          {/* SundialTodayLine */}
          <SundialTodayLine
            windowLabel="Steady pace"
            headline="Protect two quiet morning hours for the work that actually moves your role forward."
            oneAction="Write down the two non-negotiables for your next role before replying to any recruiter."
            streakDays={6}
            goodHour="10:30 – 11:45 AM"
            actionButtonLabel="Open today’s full note"
            onOpenNote={() => {}}
          />

          {/* Interactive PillarCompassRadar */}
          <div
            className="card"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '18px',
              alignItems: 'center',
            }}
          >
            <div>
              <div className="lbl2">Disha chart</div>
              <div className="ct" style={{marginTop: '4px'}}>
                Interactive 5-axis Disha chart
              </div>
              <p className="cs" style={{marginTop: '4px'}}>
                Adjust any pillar below to verify real-time geometry, pigment dots, and tabular
                scores.
              </p>
              <div style={{display: 'grid', gap: '8px', marginTop: '12px'}}>
                {CLIENT_PILLARS.map((p) => (
                  <div
                    key={p.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    <span style={{fontSize: '13.5px', fontWeight: 600, minWidth: '82px'}}>
                      {p.name_en}
                    </span>
                    <div style={{display: 'flex', gap: '4px'}}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className="tnum"
                          aria-pressed={sampleRatings[p.key] === n}
                          onClick={() =>
                            setSampleRatings((prev) => ({...prev, [p.key]: n}))
                          }
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '8px',
                            border:
                              sampleRatings[p.key] === n
                                ? `1.5px solid ${p.color}`
                                : '1px solid var(--line)',
                            background:
                              sampleRatings[p.key] === n ? p.accentBg : 'var(--bg)',
                            color: sampleRatings[p.key] === n ? p.color : 'var(--ink)',
                            fontWeight: 600,
                            fontSize: '13px',
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <PillarCompassRadar
              ratings={sampleRatings}
              primaryFocus="artha"
              size={260}
            />
          </div>

          {/* SeasonRibbon Showcase */}
          <div className="card" style={{display: 'grid', gap: '12px'}}>
            <div className="lbl2">SeasonRibbon · 90-day pigment bands (never hue-only)</div>
            <SeasonRibbon
              pillar="dharma"
              pillarName="Career & Work"
              strength="supportive"
              userRating={sampleRatings.dharma}
              headline="Constructive stretch for visible ownership and structured interviews"
              guidance="Your active period supports clear, deliberate proposals. Lead with proof of past work rather than urgency."
            />
            <SeasonRibbon
              pillar="artha"
              pillarName="Money"
              strength="lower-energy"
              userRating={sampleRatings.artha}
              headline="Lower-energy window — protect cash buffer before committing"
              guidance="Treat the next 6 weeks as an audit window: simplify recurring spends and keep major fixed commitments light."
            />
            <SeasonRibbon
              pillar="swasthya"
              pillarName="Health"
              strength="steady"
              userRating={sampleRatings.swasthya}
              headline="Steady recovery rhythm when sleep stays predictable"
              guidance="A consistent wind-down hour does more for decision clarity this month than adding extra hours at the desk."
            />
          </div>

          {/* EditorialInsightCard + GuideSignatureLine */}
          <EditorialInsightCard
            kicker="EditorialInsightCard · Career & Work"
            title="You do not need to decide before your 6-month buffer is clear"
            pillar="dharma"
            whyItems={[
              {
                key: 'ratings',
                label: 'Your 5-area check-in',
                summary: 'Money rated 2/5 while Career & Work rated 4/5.',
              },
              {
                key: 'unsettled',
                label: 'What feels unsettled',
                summary: '“Comparing a steady current role against a higher-pay startup offer.”',
              },
            ]}
            howCalculatedContent={
              <div>
                Deterministic planetary ephemeris (Lahiri ayanamsa) combined with active Venus /
                Jupiter sub-period dates, your personal context, and Divyantar’s structured guidance rubric.
              </div>
            }
            footer={
              <GuideSignatureLine
                name="Divyantar Guide"
                role={`${BRAND_NAME} Guide`}
                dateLabel="Updated today · IST"
              />
            }
          >
            <p className="cs" style={{color: 'var(--ink)', margin: 0, lineHeight: 1.65}}>
              When financial cushion feels thin, even a good career move starts feeling urgent.
              Give yourself two calm weeks to verify runway and role scope in writing before signing.
            </p>
          </EditorialInsightCard>

          {/* CompassShareCard */}
          <CompassShareCard
            pillar="kama"
            pillarName="Love & Family"
            headline="Choose one honest, unhurried conversation over three quick check-ins"
            excerpt="This month rewards listening with full attention rather than trying to fix everything in one sitting."
            windowNote="Current life period: Venus · Sub-period: Jupiter"
            onCopySuccess={() => {
              setCopiedMsg('Share note copied.');
              window.setTimeout(() => setCopiedMsg(''), 2000);
            }}
          />
          {copiedMsg && (
            <div style={{fontSize: '12.5px', color: 'var(--green)', fontWeight: 600}}>
              {copiedMsg}
            </div>
          )}

          {/* Accessible Controls (>= 44px tap targets) */}
          <div className="card" style={{display: 'grid', gap: '12px'}}>
            <div className="lbl2">05 · Accessible Controls (&gt;= 44px tap targets)</div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '10px',
              }}
            >
              <button type="button" className="btn gold">
                Primary Ink CTA
              </button>
              <button type="button" className="btn soft">
                Secondary Soft
              </button>
              <button type="button" className="btn line">
                Ink Hairline Outline
              </button>
            </div>
            <div className="opts">
              <button type="button" className="opt" aria-pressed="true">
                Selected option
              </button>
              <button type="button" className="opt" aria-pressed="false">
                Unselected option
              </button>
              <span className="chip">Neutral tag</span>
              <span className="chip g">Turmeric note</span>
              <span className="chip ok">Neem steady</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
