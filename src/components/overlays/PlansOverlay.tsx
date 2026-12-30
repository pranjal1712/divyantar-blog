import React, {useEffect, useMemo, useState} from 'react';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {api} from '../../lib/api';
import {formatAskCreditsLeft, getAskCreditStatus} from '../../lib/askProfileHelpers';
import {useAppStore} from '../../store/useAppStore';
import type {BillingCatalogItem, BillingItemKey} from '../../types/v2BuildB';
import {BILLING_CATALOG_ITEMS} from '../../lib/pricingCatalog';
import {OverlayTopBar} from './OverlayTopBar';

type PlansTabKey = 'sawaal' | 'reports' | 'parivaar';

const FALLBACK_CATALOG_ITEMS: Record<BillingItemKey, BillingCatalogItem> = BILLING_CATALOG_ITEMS;

export const PlansOverlay: React.FC = () => {
  const {
    state,
    closeOverlay,
    openOverlay,
    setTab,
    setSelectedProfileId,
    setPostUnlockPendingAsk,
    askQuestion,
    refreshBillingCatalog,
    purchaseBillingItemAction,
    refreshFamilyOverview,
    showToast,
  } = useAppStore();

  const lang = state.language ?? 'en';
  const isHi = lang === 'hi';
  const isHinglish = lang === 'hinglish';
  const [activeTab, setActiveTab] = useState<PlansTabKey>(state.plansInitialTab || 'sawaal');
  const [busyKey, setBusyKey] = useState<BillingItemKey | null>(null);
  const [welcomePlan, setWelcomePlan] = useState<'plus' | 'family' | null>(null);
  const [paywallMode, setPaywallMode] = useState<'beta' | 'live'>('live');
  const [configSubsEnabled, setConfigSubsEnabled] = useState<boolean>(true);
  const catalog = state.billingCatalog;

  const subscriptionsEnabled =
    typeof catalog?.subscriptionsEnabled === 'boolean'
      ? catalog.subscriptionsEnabled
      : configSubsEnabled;
  const effectivePaywallMode = catalog?.paywallMode ?? paywallMode;
  const useRazorpayCheckout = Boolean(catalog?.useRazorpayCheckout);
  const showTestModeBadge = Boolean(catalog?.showTestModeBadge);

  useEffect(() => {
    const requested = state.plansInitialTab || 'sawaal';
    setActiveTab(requested === 'parivaar' && !subscriptionsEnabled ? 'sawaal' : requested);
  }, [state.plansInitialTab, subscriptionsEnabled]);

  useEffect(() => {
    void refreshBillingCatalog();
    void api
      .getAuthConfig()
      .then((cfg) => {
        if (cfg.paywallMode === 'beta' || cfg.paywallMode === 'live') {
          setPaywallMode(cfg.paywallMode);
        }
        if (typeof cfg.subscriptionsEnabled === 'boolean') {
          setConfigSubsEnabled(cfg.subscriptionsEnabled);
        }
      })
      .catch(() => {});
    trackAnalyticsEvent('paywall_view', {source: 'plans_overlay', tab: state.plansInitialTab || 'sawaal'});
    void api.trackFunnelEvent('paywall_view', state.uid || 'anon').catch(() => {});
  }, [refreshBillingCatalog, state.uid, state.plansInitialTab]);

  const handlePay = async (itemKey: BillingItemKey) => {
    if (busyKey) return;
    if (itemKey === 'session_astrologer') {
      closeOverlay();
      setTab('guide');
      return;
    }
    if (!useRazorpayCheckout) {
      const priceInr = FALLBACK_CATALOG_ITEMS[itemKey]?.priceInr ?? 0;
      trackAnalyticsEvent('checkout_open', {item_key: itemKey, value: priceInr, currency: 'INR'});
    }
    void api.trackFunnelEvent('checkout_started', state.uid || 'anon').catch(() => {});
    setBusyKey(itemKey);
    const res = await purchaseBillingItemAction(itemKey);
    setBusyKey(null);
    if (!res.ok) return;

    if (!useRazorpayCheckout) {
      showToast(
        isHi ? 'अनलॉक हो गया।' : isHinglish ? 'Unlock ho gaya.' : 'Unlocked.'
      );
    }
    void refreshFamilyOverview().catch(() => {});

    // Post-payment Welcome screen for Plus / Family subscriptions
    if (
      itemKey === 'sub_plus' ||
      itemKey === 'sub_family' ||
      res.subscriptionWelcomePlan === 'plus' ||
      res.subscriptionWelcomePlan === 'family'
    ) {
      const plan: 'plus' | 'family' =
        res.subscriptionWelcomePlan ?? (itemKey === 'sub_family' ? 'family' : 'plus');
      setWelcomePlan(plan);
      return;
    }

    const isAskCreditUnlock =
      itemKey === 'pack_1' ||
      itemKey === 'pack_3' ||
      itemKey === 'pack_10';

    const queuedAsk = state.postUnlockPendingAsk;
    if (isAskCreditUnlock && queuedAsk?.question) {
      const targetProfileId = queuedAsk.forProfileId || state.selectedProfileId || 'self';
      setPostUnlockPendingAsk(null);
      setSelectedProfileId(targetProfileId);
      closeOverlay();
      setTab('ask');
      void askQuestion(queuedAsk.question, 0, queuedAsk.inputSource, {
        forProfileId: targetProfileId,
      });
      return;
    }

    const returnTarget = state.plansReturnTarget;
    if (itemKey === 'report_yearly' || itemKey === 'report_couple' || returnTarget?.tab === 'reports') {
      closeOverlay();
      setTab('reports');
      return;
    }
    if (itemKey === 'addon_extra_member' || returnTarget?.overlay === 'family') {
      openOverlay('family');
      return;
    }
    if (
      itemKey === 'pack_1' ||
      itemKey === 'pack_3' ||
      itemKey === 'pack_10' ||
      returnTarget?.tab === 'ask' ||
      Boolean(state.pendingAskQuestion || state.askLastFailedQuestion)
    ) {
      closeOverlay();
      setTab('ask');
      return;
    }
    closeOverlay();
  };

  const isItemOwned = (item: BillingCatalogItem): boolean => {
    const b = catalog?.state;
    if (!b) return false;
    if (item.key === 'sub_plus') return b.activeSubscription === 'plus' || b.activeSubscription === 'family';
    if (item.key === 'sub_family') return b.activeSubscription === 'family';
    if (item.key === 'report_yearly') return b.unlockedReports.yearly;
    if (item.key === 'report_couple') return b.unlockedReports.couple;
    return false;
  };

  const itemsByTab = useMemo(() => {
    const pick = (key: BillingItemKey): BillingCatalogItem => {
      const all = [
        ...(catalog?.packs ?? []),
        ...(catalog?.subscriptions ?? []),
        ...(catalog?.reportsAndSessions ?? []),
      ];
      return all.find((x) => x.key === key) ?? FALLBACK_CATALOG_ITEMS[key];
    };

    // 1. Questions tab: 1 = ₹99, 3 = ₹199 (Most picked), 10 = ₹499
    const questionItems: BillingCatalogItem[] = [
      {...pick('pack_1'), title: isHi ? '1 सवाल' : isHinglish ? '1 Sawaal' : '1 Question', priceInr: 99},
      {
        ...pick('pack_3'),
        title: isHi ? '3 सवाल' : isHinglish ? '3 Sawaal' : '3 Questions',
        badge: isHi ? 'सबसे लोकप्रिय' : 'Most picked',
        priceInr: 199,
      },
      {...pick('pack_10'), title: isHi ? '10 सवाल' : isHinglish ? '10 Sawaal' : '10 Questions', priceInr: 499},
    ];

    // 2. Reports tab: Yearly ₹399, Couple ₹499, Astrologer call 30 min ₹1,000
    const reportItems: BillingCatalogItem[] = [
      {...pick('report_yearly'), title: isHi ? 'वार्षिक रिपोर्ट' : 'Yearly', priceInr: 399},
      {...pick('report_couple'), title: isHi ? 'कपल रिपोर्ट' : 'Couple', priceInr: 499},
      {
        ...pick('session_astrologer'),
        title: isHi ? 'ज्योतिषी कॉल (30 मिनट)' : 'Astrologer call (30 min)',
        priceInr: 1000,
      },
    ];

    // 3. Plans tab: Plus ₹299/month, Family ₹599/month (Extra member nested under Family card, NOT separate!)
    const planItems: BillingCatalogItem[] = [
      {...pick('sub_plus'), title: 'Plus', priceInr: 299},
      {...pick('sub_family'), title: 'Family', priceInr: 599},
    ];

    const extraMemberAddon = pick('addon_extra_member');

    return {
      sawaal: questionItems,
      reports: reportItems,
      parivaar: planItems,
      extraMemberAddon,
    };
  }, [catalog, isHi, isHinglish]);

  const creditStatus = getAskCreditStatus({
    billingState: catalog?.state ?? null,
    serverRemainingToday: state.askState?.remainingToday ?? null,
  });

  const renderCard = (item: BillingCatalogItem) => {
    const owned = isItemOwned(item);
    const isMostPicked = item.key === 'pack_3';
    const isFamily = item.key === 'sub_family';
    const topFeatures = item.features.slice(0, 2);

    return (
      <div
        key={item.key}
        data-testid={`billing-item-${item.key}`}
        className="ns-glass"
        style={{
          padding: '18px 16px',
          border: isMostPicked
            ? '1.5px solid #F2A93B'
            : owned
              ? '1px solid rgba(79, 203, 138, 0.5)'
              : '1px solid rgba(255, 255, 255, 0.13)',
          background: isMostPicked
            ? 'linear-gradient(145deg, rgba(242, 169, 59, 0.16), rgba(14, 16, 48, 0.88))'
            : 'rgba(255, 255, 255, 0.055)',
          display: 'grid',
          gap: '12px',
        }}
      >
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px'}}>
          <div style={{minWidth: 0, display: 'grid', gap: '3px'}}>
            <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
              <span style={{fontFamily: 'var(--serif)', fontSize: '19px', fontWeight: 500, color: '#FBF5E6'}}>
                {item.title}
              </span>
              {item.badge && (
                <span
                  data-testid={`billing-badge-${item.key}`}
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: 'rgba(242, 169, 59, 0.22)',
                    color: '#F7B84F',
                    border: '1px solid rgba(242, 169, 59, 0.45)',
                  }}
                >
                  {item.badge}
                </span>
              )}
              {owned && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: 'rgba(79, 203, 138, 0.18)',
                    color: '#6FE3A5',
                  }}
                >
                  {isHi ? 'सक्रिय' : 'Active'}
                </span>
              )}
            </div>
            <div style={{fontSize: '13px', color: '#B9BBDD', lineHeight: 1.4}}>{item.subtitle}</div>
          </div>

          <div style={{textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0}}>
            <div className="tnum" style={{fontSize: '20px', fontWeight: 700, color: '#F2A93B'}}>
              ₹{item.priceInr.toLocaleString('en-IN')}
            </div>
            <div style={{fontSize: '11.5px', color: '#B9BBDD'}}>
              {item.billingCycle === 'monthly'
                ? isHi
                  ? '/माह'
                  : '/month'
                : isHi
                  ? 'एक बार'
                  : 'one-time'}
            </div>
          </div>
        </div>

        <div style={{display: 'grid', gap: '5px', fontSize: '13px', color: '#E6E2F0'}}>
          {topFeatures.map((f, idx) => (
            <div key={idx} style={{display: 'flex', gap: '8px', alignItems: 'baseline'}}>
              <span style={{color: '#F2A93B', fontSize: '10px'}}>✦</span>
              <span>{f}</span>
            </div>
          ))}
        </div>

        {item.billingCycle === 'monthly' && (
          <div style={{fontSize: '12px', color: '#9EA2CC'}}>
            {isHi
              ? 'हर महीने खरीदारी की तारीख पर नवीनीकरण · कभी भी रद्द करें'
              : 'Renews on your purchase date every month · Cancel anytime'}
          </div>
        )}

        <button
          type="button"
          disabled={busyKey !== null || owned}
          onClick={() => void handlePay(item.key)}
          data-testid={`billing-pay-${item.key}`}
          className={isMostPicked && !owned ? 'btn ns-gold-btn' : undefined}
          style={{
            width: '100%',
            minHeight: '46px',
            padding: '10px 16px',
            borderRadius: '999px',
            border: owned
              ? '1px solid rgba(79,203,138,0.4)'
              : isMostPicked
                ? 'none'
                : '1px solid rgba(242,169,59,0.5)',
            background: owned
              ? 'rgba(79,203,138,0.16)'
              : isMostPicked
                ? undefined
                : 'rgba(242,169,59,0.16)',
            color: owned ? '#6FE3A5' : isMostPicked ? '#0E1030' : '#F7B84F',
            fontWeight: 700,
            fontSize: '14px',
            cursor: owned ? 'default' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          {busyKey === item.key && (
            <span className="ns-btn-spinner" aria-hidden="true" />
          )}
          <span>
            {item.key === 'session_astrologer'
              ? isHi
                ? 'निःशुल्क · कॉल बुक करें'
                : 'Free · Book call'
              : owned
                ? isHi
                  ? 'अनलॉक है ✓'
                  : 'Active ✓'
                : busyKey === item.key
                  ? isHi
                    ? 'प्रक्रिया जारी है…'
                    : useRazorpayCheckout
                      ? 'Opening checkout…'
                      : 'Unlocking…'
                  : item.billingCycle === 'monthly'
                    ? isHi
                      ? `सब्सक्राइब करें · ₹${item.priceInr.toLocaleString('en-IN')}/माह`
                      : `Subscribe · ₹${item.priceInr.toLocaleString('en-IN')}/month`
                    : useRazorpayCheckout
                      ? isHi
                        ? `भुगतान करें · ₹${item.priceInr.toLocaleString('en-IN')}`
                        : `Pay ₹${item.priceInr.toLocaleString('en-IN')}`
                      : isHi
                        ? `अनलॉक करें · ₹${item.priceInr.toLocaleString('en-IN')}`
                        : `Unlock · ₹${item.priceInr.toLocaleString('en-IN')}`}
          </span>
        </button>

        {/* Extra member nested directly under the Family card (NOT a separate plan card) */}
        {isFamily && (
          <div
            data-testid="billing-addon-under-family"
            style={{
              marginTop: '4px',
              paddingTop: '12px',
              borderTop: '1px solid rgba(255, 255, 255, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{minWidth: 0, flex: '1 1 180px'}}>
              <div style={{fontSize: '13px', fontWeight: 600, color: '#FBF5E6'}}>
                {isHi
                  ? '+ ₹99/माह प्रति अतिरिक्त सदस्य (Family ऐड-ऑन)'
                  : '+ ₹99/month per extra member (add-on to Family)'}
              </div>
              <div style={{fontSize: '12px', color: '#B9BBDD', marginTop: '2px'}}>
                {isHi
                  ? 'कुल 6 परिवार सदस्यों तक जोड़ें।'
                  : 'Add extra family profiles up to 6 total.'}
              </div>
            </div>
            <button
              type="button"
              disabled={busyKey !== null}
              data-testid="billing-pay-addon_extra_member"
              onClick={() => void handlePay('addon_extra_member')}
              style={{
                minHeight: '44px',
                padding: '8px 14px',
                borderRadius: '999px',
                border: '1px solid rgba(242, 169, 59, 0.45)',
                background: 'rgba(242, 169, 59, 0.12)',
                color: '#F7B84F',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {busyKey === 'addon_extra_member'
                ? isHi
                  ? 'जोड़ रहे हैं…'
                  : 'Adding…'
                : isHi
                  ? '+ ₹99 जोड़ें'
                  : '+ Add ₹99/mo'}
            </button>
          </div>
        )}
      </div>
    );
  };

  const tabs: Array<{key: PlansTabKey; label: string}> = subscriptionsEnabled
    ? [
        {key: 'sawaal', label: isHi ? 'सवाल' : 'Questions'},
        {key: 'reports', label: isHi ? 'रिपोर्ट' : 'Reports'},
        {key: 'parivaar', label: isHi ? 'प्लान' : 'Plans'},
      ]
    : [
        {key: 'sawaal', label: isHi ? 'सवाल' : 'Questions'},
        {key: 'reports', label: isHi ? 'रिपोर्ट' : 'Reports'},
      ];

  const resolvedTab: PlansTabKey =
    activeTab === 'parivaar' && !subscriptionsEnabled ? 'sawaal' : activeTab;
  const activeItems = itemsByTab[resolvedTab];

  if (welcomePlan) {
    const isFamilyWelcome = welcomePlan === 'family';
    const unlockedList = isFamilyWelcome
      ? [
          '40 shared monthly questions across all saved profiles',
          'You + 3 family member profiles included (add more up to 6)',
          'Full 90-day Disha timing maps for everyone',
          'Full Monthly report with next-month preview',
          'Full Couple compatibility report unlocked',
        ]
      : [
          '12 monthly questions on your birth chart',
          'Full 90-day Disha timing map unlocked',
          'Full Monthly report with next-month preview',
          'Renews on your purchase date every month · Cancel anytime',
        ];

    return (
      <div
        className="ov ns-screen-enter"
        data-testid={`subscription-welcome-${welcomePlan}`}
        style={{background: '#0E1030', color: '#FBF5E6'}}
      >
        <OverlayTopBar
          title={isFamilyWelcome ? 'Welcome to Family' : 'Welcome to Plus'}
          onBack={() => {
            setWelcomePlan(null);
            closeOverlay();
          }}
        />
        <div
          className="ov-body"
          style={{
            padding: '24px 16px 88px',
            display: 'grid',
            gap: '16px',
            maxWidth: '520px',
            margin: '0 auto',
            width: '100%',
          }}
        >
          <div
            className="ns-glass"
            style={{
              padding: '22px 18px',
              border: '1px solid rgba(79, 203, 138, 0.45)',
              background:
                'linear-gradient(155deg, rgba(79, 203, 138, 0.14), rgba(14, 16, 48, 0.92))',
              display: 'grid',
              gap: '14px',
            }}
          >
            <div style={{fontSize: '12px', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#6FE3A5'}}>
              Subscription active
            </div>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--serif)',
                fontSize: '26px',
                fontWeight: 500,
                color: '#FBF5E6',
              }}
            >
              {isFamilyWelcome ? 'Welcome to Divyantar Family' : 'Welcome to Divyantar Plus'}
            </h2>
            <p style={{margin: 0, fontSize: '13.5px', color: '#D4D5EE', lineHeight: 1.5}}>
              Your first month&apos;s question credits and timing unlocks are ready right now.
            </p>
            <ul style={{margin: 0, paddingLeft: '18px', display: 'grid', gap: '7px', fontSize: '13.5px', color: '#FBF5E6'}}>
              {unlockedList.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>

          <div style={{display: 'grid', gap: '10px'}}>
            <button
              type="button"
              className="btn ns-gold-btn"
              data-testid="welcome-action-ask"
              style={{minHeight: '48px'}}
              onClick={() => {
                const queuedAsk = state.postUnlockPendingAsk;
                setWelcomePlan(null);
                closeOverlay();
                setTab('ask');
                if (queuedAsk?.question) {
                  const targetProfileId = queuedAsk.forProfileId || state.selectedProfileId || 'self';
                  setPostUnlockPendingAsk(null);
                  setSelectedProfileId(targetProfileId);
                  void askQuestion(queuedAsk.question, 0, queuedAsk.inputSource, {
                    forProfileId: targetProfileId,
                  });
                }
              }}
            >
              Ask a question
            </button>

            <button
              type="button"
              className="btn soft"
              data-testid="welcome-action-reports"
              style={{minHeight: '46px'}}
              onClick={() => {
                setWelcomePlan(null);
                closeOverlay();
                setTab('reports');
              }}
            >
              {isFamilyWelcome ? 'Open Couple & Monthly reports' : 'Open Yearly & Monthly reports'}
            </button>

            {isFamilyWelcome && (
              <button
                type="button"
                className="btn soft"
                data-testid="welcome-action-family"
                style={{minHeight: '46px'}}
                onClick={() => {
                  setWelcomePlan(null);
                  openOverlay('family');
                }}
              >
                Add family member
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="ov ns-screen-enter"
      data-testid="plans-overlay"
      style={{background: '#0E1030', color: '#FBF5E6'}}
    >
      <OverlayTopBar
        title={
          subscriptionsEnabled
            ? isHi
              ? 'प्लान और पैक'
              : isHinglish
                ? 'Plans & Packs'
                : 'Plans'
            : isHi
              ? 'पैक और रिपोर्ट'
              : 'Packs & Reports'
        }
        onBack={closeOverlay}
      />

      <div
        className="ov-body"
        style={{
          padding: '16px 16px 88px',
          display: 'grid',
          gap: '16px',
          maxWidth: '520px',
          margin: '0 auto',
          width: '100%',
        }}
      >
        {showTestModeBadge && (
          <div
            data-testid="razorpay-test-mode-badge"
            style={{
              padding: '8px 12px',
              borderRadius: '10px',
              background: 'rgba(242, 169, 59, 0.18)',
              border: '1px solid rgba(242, 169, 59, 0.55)',
              color: '#F7B84F',
              fontSize: '12px',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textAlign: 'center',
            }}
          >
            TEST MODE — no real money
          </div>
        )}

        {/* Beta Free Banner + Balance */}
        <div
          className="ns-glass"
          data-testid="plans-beta-banner"
          style={{
            padding: '16px',
            borderColor: 'rgba(242, 169, 59, 0.36)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{minWidth: 0, display: 'grid', gap: '3px'}}>
            <div className="ns-label">
              {isHi ? 'आपका बैलेंस' : 'Your balance'}
            </div>
            <div
              style={{fontSize: '18px', fontWeight: 700, color: '#FBF5E6'}}
              data-testid="plans-balance-credits"
            >
              {creditStatus.isOutOfCredits
                ? isHi
                  ? 'आपका मुफ़्त सवाल उपयोग हो चुका है — एक पैक चुनें'
                  : isHinglish
                    ? 'Aapka free sawaal use ho gaya — ek pack choose karein'
                    : 'Your free question is used — choose a pack'
                : !creditStatus.isSubscribed &&
                    (catalog?.state.questionCredits ?? 0) === 0 &&
                    !catalog?.state.freeFirstQuestionUsed
                  ? isHi
                    ? '1 मुफ़्त सवाल उपलब्ध'
                    : isHinglish
                      ? '1 free sawaal available'
                      : '1 free question'
                  : formatAskCreditsLeft(creditStatus.remainingCredits, lang)}
            </div>
            <div style={{fontSize: '12.5px', color: '#B9BBDD'}}>
              {isHi
                ? 'वन-टाइम पैक और रिपोर्ट्स · सुरक्षित Razorpay भुगतान'
                : 'One-time packs & reports · Secure checkout via Razorpay'}
            </div>
          </div>
          {subscriptionsEnabled && (
            <span
              style={{
                padding: '5px 11px',
                borderRadius: '999px',
                background: 'rgba(79, 203, 138, 0.16)',
                border: '1px solid rgba(79, 203, 138, 0.4)',
                color: '#6FE3A5',
                fontSize: '11.5px',
                fontWeight: 700,
                textTransform: 'uppercase',
                flexShrink: 0,
              }}
            >
              {catalog?.state.activeSubscription || 'free'}
            </span>
          )}
        </div>

        {/* Clean Tabs: Questions | Reports (Plans tab shown only when SUBSCRIPTIONS_ENABLED=true) */}
        <div
          role="tablist"
          aria-label="Plans categories"
          data-testid="plans-tabs"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
            gap: '6px',
            padding: '4px',
            borderRadius: '16px',
            background: 'rgba(255, 255, 255, 0.055)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          {tabs.map((t) => {
            const selected = resolvedTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`plans-tab-${t.key}`}
                onClick={() => setActiveTab(t.key)}
                style={{
                  minHeight: '44px',
                  padding: '8px 6px',
                  borderRadius: '12px',
                  border: selected ? '1px solid rgba(242,169,59,0.5)' : '1px solid transparent',
                  background: selected ? 'rgba(242, 169, 59, 0.2)' : 'transparent',
                  color: selected ? '#F7B84F' : '#D4D5EE',
                  fontSize: '13.5px',
                  fontWeight: selected ? 700 : 500,
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Active Tab Cards */}
        <div style={{display: 'grid', gap: '14px'}} data-testid={`plans-panel-${resolvedTab}`}>
          {activeItems.map(renderCard)}
        </div>

        {/* Legal & refund policy footer links */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '14px',
            paddingTop: '6px',
            fontSize: '12px',
            color: '#9A9DC2',
          }}
        >
          <a href="/terms" target="_blank" rel="noopener noreferrer" style={{color: '#B9BBDD', textDecoration: 'underline'}}>
            Terms
          </a>
          <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{color: '#B9BBDD', textDecoration: 'underline'}}>
            Privacy
          </a>
          <a href="/refund-policy" target="_blank" rel="noopener noreferrer" style={{color: '#B9BBDD', textDecoration: 'underline'}}>
            Refund policy
          </a>
          <a href="/contact" target="_blank" rel="noopener noreferrer" style={{color: '#B9BBDD', textDecoration: 'underline'}}>
            Contact
          </a>
        </div>
      </div>
    </div>
  );
};
