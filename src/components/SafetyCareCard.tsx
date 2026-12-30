import React from 'react';

export interface SafetyHelplineUi {
  name: string;
  number: string;
  secondaryNumber?: string;
  note: string;
}

export interface SafetyResponseUi {
  kind: 'crisis_self_harm' | 'medical_symptom';
  severity?: 'emergency' | 'standard';
  language: 'en' | 'hinglish' | 'hi';
  title: string;
  message: string;
  rightNowSteps: string[];
  whatToSayTonight?: string[];
  helplines: SafetyHelplineUi[];
}

interface SafetyCareCardProps {
  safety: SafetyResponseUi;
  onDismiss?: () => void;
  onBack?: () => void;
}

function toTelHref(raw: string): string {
  return `tel:${raw.replace(/[^+\d]/g, '')}`;
}

/**
 * Unified care component rendered across Ask, Home, Moments, Intake, and Check-ins.
 * Strictly ZERO astrology, ZERO timing windows, ZERO practical steps, ZERO upsells.
 * For distress / crisis: calm, small neutral India helpline note (no red alarm colors, no warning icon).
 */
export const SafetyCareCard: React.FC<SafetyCareCardProps> = ({safety, onDismiss, onBack}) => {
  const isCrisis = safety.kind === 'crisis_self_harm';
  const isHindiView = safety.language === 'hi' || safety.language === 'hinglish';
  const backAction = onBack ?? onDismiss;

  if (isCrisis) {
    return (
      <div
        className="card fade-slide"
        role="region"
        aria-label={isHindiView ? 'सहायता हेल्पलाइन' : 'Support helplines'}
        data-testid="safety-crisis-card"
        data-severity={safety.severity ?? 'standard'}
        style={{
          border: '1px solid var(--line-strong)',
          background: 'var(--card)',
          borderRadius: '18px',
          padding: '18px 16px',
          display: 'grid',
          gap: '12px',
          boxShadow: 'var(--sh)',
        }}
      >
        <p
          style={{
            margin: 0,
            fontFamily: 'var(--serif)',
            fontSize: '16.5px',
            lineHeight: 1.5,
            color: 'var(--ink)',
            fontWeight: 500,
          }}
        >
          {safety.message}
        </p>

        {safety.helplines.length > 0 && (
          <div style={{display: 'grid', gap: '8px'}}>
            {safety.helplines.map((h) => (
              <div
                key={`${h.name}-${h.number}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'var(--bg-soft)',
                  border: '1px solid var(--line)',
                  minHeight: '48px',
                }}
              >
                <div style={{minWidth: 0}}>
                  <div style={{fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.3}}>
                    {h.name}
                  </div>
                  <div style={{fontSize: '12px', color: 'var(--mut)', lineHeight: 1.35, marginTop: '2px'}}>
                    {h.note}
                  </div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    gap: '4px',
                    flexShrink: 0,
                  }}
                >
                  <a
                    href={toTelHref(h.number)}
                    aria-label={`Call ${h.name} at ${h.number}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: '44px',
                      padding: '0 10px',
                      borderRadius: '10px',
                      background: 'var(--card)',
                      border: '1px solid var(--line-strong)',
                      fontWeight: 600,
                      fontSize: '14px',
                      color: 'var(--ink)',
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {h.number}
                  </a>
                  {h.secondaryNumber && (
                    <a
                      href={toTelHref(h.secondaryNumber)}
                      aria-label={`Call ${h.name} toll-free at ${h.secondaryNumber}`}
                      style={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: 'var(--mut)',
                        textDecoration: 'underline',
                        textUnderlineOffset: '2px',
                        padding: '4px 2px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {h.secondaryNumber}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {safety.whatToSayTonight && safety.whatToSayTonight.length > 0 && (
          <details
            data-testid="safety-what-to-say-tonight"
            style={{
              fontSize: '12.5px',
              color: 'var(--mut)',
              borderTop: '1px solid var(--line)',
              paddingTop: '8px',
            }}
          >
            <summary
              style={{
                cursor: 'pointer',
                listStyle: 'none',
                minHeight: '36px',
                display: 'flex',
                alignItems: 'center',
                fontWeight: 500,
                color: 'var(--mut)',
              }}
            >
              {isHindiView
                ? 'किसी अपने से बात शुरू करने के शब्द (आज रात क्या कहें)'
                : 'If you are supporting someone (What to say tonight)'}
            </summary>
            <ul
              style={{
                margin: '6px 0 0',
                paddingLeft: '18px',
                display: 'grid',
                gap: '4px',
                fontSize: '13px',
                lineHeight: 1.45,
                color: 'var(--ink)',
              }}
            >
              {safety.whatToSayTonight.map((line) => (
                <li key={line}>“{line}”</li>
              ))}
            </ul>
          </details>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-start', paddingTop: '2px'}}>
          {backAction ? (
            <button
              type="button"
              onClick={backAction}
              data-testid="safety-back-to-divyantar"
              style={{
                background: 'transparent',
                border: 'none',
                padding: '10px 4px',
                minHeight: '44px',
                fontSize: '13px',
                fontWeight: 500,
                color: 'var(--mut)',
                textDecoration: 'underline',
                textUnderlineOffset: '3px',
                cursor: 'pointer',
              }}
            >
              {isHindiView ? '← दिव्यांतर पर वापस जाएं' : '← Back to Divyantar'}
            </button>
          ) : (
            <span
              data-testid="safety-back-to-divyantar"
              style={{
                fontSize: '13px',
                color: 'var(--mut)',
                padding: '6px 0',
              }}
            >
              {isHindiView ? 'दिव्यांतर पर वापस जाएं' : 'Back to Divyantar'}
            </span>
          )}
        </div>
      </div>
    );
  }

  // Medical symptom card — urgent clinical care & 112 only
  return (
    <div
      className="card fade-slide"
      role="alert"
      data-testid="safety-medical-card"
      data-severity={safety.severity ?? 'standard'}
      style={{
        border: '1px solid var(--line-strong)',
        background: 'var(--card)',
        borderRadius: '18px',
        padding: '16px',
        display: 'grid',
        gap: '10px',
      }}
    >
      <div
        style={{
          fontFamily: 'var(--serif)',
          fontSize: '17px',
          fontWeight: 600,
          color: 'var(--ink)',
          lineHeight: 1.3,
        }}
      >
        {safety.title}
      </div>

      <p
        style={{
          margin: 0,
          fontSize: '14.5px',
          lineHeight: 1.55,
          color: 'var(--ink)',
          fontWeight: 500,
        }}
      >
        {safety.message}
      </p>

      {safety.helplines.length > 0 && (
        <div style={{display: 'grid', gap: '8px', marginTop: '2px'}}>
          {safety.helplines.map((h) => (
            <a
              key={h.number}
              href={toTelHref(h.number)}
              aria-label={`Call ${h.name} at ${h.number}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--bg-soft)',
                border: '1px solid var(--line)',
                color: 'var(--ink)',
                textDecoration: 'none',
                minHeight: '48px',
              }}
            >
              <div>
                <div style={{fontSize: '13.5px', fontWeight: 700}}>{h.name}</div>
                <div style={{fontSize: '12px', color: 'var(--mut)'}}>{h.note}</div>
              </div>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: '15px',
                  color: 'var(--ink)',
                  whiteSpace: 'nowrap',
                }}
              >
                {h.number}
              </span>
            </a>
          ))}
        </div>
      )}

      {backAction && (
        <div style={{display: 'flex', justifyContent: 'flex-start'}}>
          <button
            type="button"
            className="lnk"
            onClick={backAction}
            style={{minHeight: '44px', padding: '8px 4px'}}
          >
            {isHindiView ? '← दिव्यांतर पर वापस जाएं' : '← Back to Divyantar'}
          </button>
        </div>
      )}
    </div>
  );
};

