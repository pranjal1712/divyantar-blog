import React, {useEffect, useRef, useState} from 'react';
import {getAppCopy} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import type {
  PricingConfigResponse,
  PricingPlacementKey,
  PricingPlanConfig,
  PricingPlanKey,
} from '../../types/pricing';

function getPlacementHeading(
  placement: PricingPlacementKey,
  dailyLimit: number,
  language: 'en' | 'hinglish' | 'hi'
): {title: string; subtitle: string} {
  if (language === 'hi') {
    switch (placement) {
      case 'ask_quota_3':
        return {
          title: 'आगे के सवाल पूछें',
          subtitle: `आपने आज के ${dailyLimit} सवाल पूछ लिए हैं। आगे पूछने के लिए Plus चुनें।`,
        };
      case 'disha_week_2':
        return {
          title: 'पूरे 90 दिन की दिशा देखें',
          subtitle: 'सप्ताह 2 से 12 के सभी समय, तारीख़ें और अगले कदम पढ़ें।',
        };
      case 'detailed_report':
        return {
          title: 'पूरी रिपोर्ट पढ़ें',
          subtitle: 'आपकी जन्म कुंडली के अनुसार पूरा समय विवरण और व्यावहारिक कदम पढ़ें।',
        };
      case 'guide_call':
        return {
          title: 'गाइड से निजी कॉल बुक करें',
          subtitle: 'अपने समय और अगले कदम पर 1-ऑन-1 सीधी बातचीत करें।',
        };
    }
  }
  if (language === 'hinglish') {
    switch (placement) {
      case 'ask_quota_3':
        return {
          title: 'Aage ke sawaal poochhein',
          subtitle: `Aapne aaj ke ${dailyLimit} sawaal poochh liye hain. Aage jaari rakhne ke liye Plus lein.`,
        };
      case 'disha_week_2':
        return {
          title: 'Poore 90 din ki Disha dekhein',
          subtitle: 'Hafte 2 se 12 tak ke sabhi timing windows, dates aur agle kadam dekhein.',
        };
      case 'detailed_report':
        return {
          title: 'Poori report padhein',
          subtitle: 'Aapki kundli ke hisaab se poora timing breakdown aur practical options padhein.',
        };
      case 'guide_call':
        return {
          title: 'Guide se private call book karein',
          subtitle: 'Apne samay aur agle kadam par 1-on-1 seedhi baat karein.',
        };
    }
  }
  switch (placement) {
    case 'ask_quota_3':
      return {
        title: 'Keep asking questions',
        subtitle: `You have used your ${dailyLimit} questions for today. Get Plus to keep going.`,
      };
    case 'disha_week_2':
      return {
        title: 'See your full 90-day Disha',
        subtitle: 'Read Weeks 2 to 12 with every timing window, date range, and weekly step.',
      };
    case 'detailed_report':
      return {
        title: 'Read your full report',
        subtitle: 'See the full timing breakdown and practical options prepared from your chart.',
      };
    case 'guide_call':
      return {
        title: 'Book a private Guide call',
        subtitle: 'Talk through your timing windows and next step 1-on-1 with a Divyantar guide.',
      };
  }
}

export interface PricingTestSheetProps {
  overrideActive?: {placement: PricingPlacementKey; openedAt: number} | null;
  overrideConfig?: PricingConfigResponse | null;
}

export const PricingTestSheet: React.FC<PricingTestSheetProps> = ({
  overrideActive,
  overrideConfig,
}) => {
  const {
    state,
    confirmTestUnlock,
    dismissPaywall,
    logPaywallPlanSelect,
  } = useAppStore();

  const lang = state.language ?? 'en';
  const copy = getAppCopy(lang);
  const active = overrideActive !== undefined ? overrideActive : state.activePaywall;
  const config = overrideConfig !== undefined ? overrideConfig : state.pricingConfig;
  const [selectedPlanKey, setSelectedPlanKey] = useState<PricingPlanKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [unlockedMessage, setUnlockedMessage] = useState<string | null>(null);
  const openedAtRef = useRef<number>(Date.now());

  const placementPlans: PricingPlanConfig[] = React.useMemo(() => {
    if (!active || !config) return [];
    const matched = config.plans.filter((p) => p.placements.includes(active.placement));
    return matched.length > 0 ? matched : config.plans.slice(0, 1);
  }, [active, config]);

  const activePlan: PricingPlanConfig | null = React.useMemo(() => {
    if (placementPlans.length === 0) return null;
    if (selectedPlanKey) {
      const found = placementPlans.find((p) => p.planKey === selectedPlanKey);
      if (found) return found;
    }
    return placementPlans[0];
  }, [placementPlans, selectedPlanKey]);

  useEffect(() => {
    if (!active) {
      setSelectedPlanKey(null);
      setSubmitting(false);
      setUnlockedMessage(null);
      return;
    }
    openedAtRef.current = Date.now();
    setUnlockedMessage(null);
    setSubmitting(false);
    if (placementPlans[0]) {
      setSelectedPlanKey(placementPlans[0].planKey);
    }
  }, [active, placementPlans]);

  if (!active || !config || !activePlan) return null;

  const dailyLimit = config.askSoftPaywallAfter ?? state.askState?.dailyLimit ?? 25;
  const heading = getPlacementHeading(active.placement, dailyLimit, lang);

  const handleSelectPlan = (plan: PricingPlanConfig) => {
    setSelectedPlanKey(plan.planKey);
    logPaywallPlanSelect(active.placement, plan);
  };

  const handleUnlock = async () => {
    if (submitting) return;
    setSubmitting(true);
    const elapsedMs = Math.max(0, Date.now() - openedAtRef.current);
    const badge = await confirmTestUnlock(activePlan, elapsedMs);
    setUnlockedMessage(badge && !/test/i.test(badge) ? badge : copy.unlocked);
    setSubmitting(false);
  };

  const handleDismiss = () => {
    if (submitting) return;
    const elapsedMs = Math.max(0, Date.now() - openedAtRef.current);
    dismissPaywall(activePlan, elapsedMs);
  };

  const payButtonLabel = submitting
    ? copy.plansUnlocking
    : lang === 'hi'
      ? `${activePlan.name} खोलें · ${activePlan.priceLabel}`
      : lang === 'hinglish'
        ? `${activePlan.name} unlock karein · ${activePlan.priceLabel}`
        : `Unlock ${activePlan.name} · ${activePlan.priceLabel}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading.title}
      data-testid="pricing-test-sheet"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(28, 26, 23, 0.56)',
        backdropFilter: 'blur(3px)',
        display: 'grid',
        alignItems: 'end',
        justifyItems: 'center',
        padding: '12px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '460px',
          borderRadius: '20px',
          padding: '18px 18px 20px',
          background: 'var(--card)',
          border: '1px solid var(--line-strong)',
          boxShadow: '0 20px 50px rgba(0,0,0,0.22)',
          display: 'grid',
          gap: '14px',
        }}
      >
        <div
          style={{
            width: '38px',
            height: '4px',
            borderRadius: '99px',
            background: 'var(--line-strong)',
            margin: '0 auto',
          }}
        />

        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '21px',
              lineHeight: 1.25,
              color: 'var(--ink)',
            }}
          >
            {heading.title}
          </h2>
          <p className="cs" style={{marginTop: '4px'}}>
            {heading.subtitle}
          </p>
        </div>

        {placementPlans.length > 1 && (
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px'}}>
            {placementPlans.map((plan) => {
              const chosen = plan.planKey === activePlan.planKey;
              return (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => handleSelectPlan(plan)}
                  style={{
                    minHeight: '54px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: chosen ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                    background: chosen ? 'var(--soft)' : 'var(--bg)',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>
                    {plan.name}
                  </div>
                  <div className="tnum" style={{fontSize: '12.5px', color: 'var(--mut)', marginTop: '2px'}}>
                    {plan.priceLabel}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div
          style={{
            padding: '14px',
            borderRadius: '14px',
            background: 'var(--bg)',
            border: '1px solid var(--line)',
            display: 'grid',
            gap: '10px',
          }}
        >
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px'}}>
            <div style={{fontSize: '16px', fontWeight: 700, color: 'var(--ink)'}}>
              {activePlan.name}
            </div>
            <div
              className="tnum"
              data-testid="pricing-sheet-price"
              style={{fontSize: '17px', fontWeight: 700, color: 'var(--ink)'}}
            >
              {activePlan.priceLabel}
            </div>
          </div>

          <ul
            style={{
              margin: 0,
              paddingLeft: '18px',
              display: 'grid',
              gap: '6px',
              fontSize: '13.5px',
              lineHeight: 1.45,
              color: 'var(--ink)',
            }}
          >
            {activePlan.features.map((feat, idx) => (
              <li key={idx}>{feat}</li>
            ))}
          </ul>
        </div>

        {unlockedMessage ? (
          <div
            data-testid="pricing-unlocked-confirmation"
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--green-soft)',
              color: 'var(--green)',
              fontSize: '14px',
              fontWeight: 700,
              textAlign: 'center',
            }}
          >
            ✓ {unlockedMessage}
          </div>
        ) : (
          <div style={{display: 'grid', gap: '8px'}}>
            <button
              type="button"
              className="btn"
              disabled={submitting}
              data-testid="pricing-unlock-btn"
              style={{minHeight: '48px'}}
              onClick={() => void handleUnlock()}
            >
              {payButtonLabel}
            </button>
            <button
              type="button"
              className="btn line"
              disabled={submitting}
              data-testid="pricing-dismiss-btn"
              style={{minHeight: '44px'}}
              onClick={handleDismiss}
            >
              {copy.notNow}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
