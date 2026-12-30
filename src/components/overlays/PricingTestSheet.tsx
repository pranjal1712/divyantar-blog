import React, {useEffect, useRef, useState} from 'react';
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
  const isHi = language === 'hi';
  switch (placement) {
    case 'ask_quota_3':
      return isHi
        ? {
            title: 'असीमित प्रश्नों के साथ आगे बढ़ें',
            subtitle: `आपने आज के ${dailyLimit} प्रश्न पूछ लिए हैं। आगे जारी रखने के लिए Disha Plus खोलें।`,
          }
        : {
            title: 'Continue with unlimited questions',
            subtitle: `You have used your ${dailyLimit} questions for today. Unlock Disha Plus to keep going.`,
          };
    case 'disha_week_2':
      return isHi
        ? {
            title: 'अपनी पूरी 90 दिन की दिशा खोलें',
            subtitle: 'सप्ताह 2–12 के सभी समय चक्र, तिथियाँ और शांत कदम देखें।',
          }
        : {
            title: 'Unlock your full 90-day Disha',
            subtitle: 'See Weeks 2–12 with every timing window, date range, and weekly step.',
          };
    case 'detailed_report':
      return isHi
        ? {
            title: 'अपनी पूरी विस्तृत रिपोर्ट खोलें',
            subtitle: 'अपनी कुंडली से तैयार समय विश्लेषण और व्यावहारिक विकल्प पढ़ें।',
          }
        : {
            title: 'Unlock your full detailed plan',
            subtitle: 'Read your full timing breakdown and practical options prepared by Divyantar from your chart.',
          };
    case 'guide_call':
      return isHi
        ? {
            title: 'निजी गाइड कॉल बुक करें',
            subtitle: 'अपने समय और अगले कदम पर 1-ऑन-1 शांत बातचीत करें।',
          }
        : {
            title: 'Book a private Guide call',
            subtitle: 'Talk through your timing windows and next step 1-on-1 with a Divyantar guide.',
          };
  }
}

/**
 * Config-driven Pricing Placement Test sheet (Phase 3).
 * Prices, names, and feature bullets come strictly from Firestore `pricing` config
 * fetched via /api/pricing/config — zero hardcoded prices in UI.
 * Never charges real money; both Unlock and Not now continue the user's flow cleanly.
 */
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
  const copy = getPlacementHeading(active.placement, dailyLimit, state.language);

  const handleSelectPlan = (plan: PricingPlanConfig) => {
    setSelectedPlanKey(plan.planKey);
    logPaywallPlanSelect(active.placement, plan);
  };

  const handleUnlock = async () => {
    if (submitting) return;
    setSubmitting(true);
    const elapsedMs = Math.max(0, Date.now() - openedAtRef.current);
    const badge = await confirmTestUnlock(activePlan, elapsedMs);
    setUnlockedMessage(badge && !/test/i.test(badge) ? badge : 'Unlocked');
    setSubmitting(false);
  };

  const handleDismiss = () => {
    if (submitting) return;
    const elapsedMs = Math.max(0, Date.now() - openedAtRef.current);
    dismissPaywall(activePlan, elapsedMs);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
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
            {copy.title}
          </h2>
          <p className="cs" style={{marginTop: '4px'}}>
            {copy.subtitle}
          </p>
        </div>

        {/* Plan selector if multiple plans map to this placement */}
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

        {/* Selected Plan Details (100% config-driven) */}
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
              {submitting ? 'Unlocking…' : `Unlock ${activePlan.name} · ${activePlan.priceLabel}`}
            </button>
            <button
              type="button"
              className="btn line"
              disabled={submitting}
              data-testid="pricing-dismiss-btn"
              style={{minHeight: '44px'}}
              onClick={handleDismiss}
            >
              {state.language === 'hi' ? 'अभी नहीं' : 'Not now'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
