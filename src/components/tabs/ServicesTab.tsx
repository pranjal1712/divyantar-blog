import React, {useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {formatAskCreditsLeft, getAskCreditStatus} from '../../lib/askProfileHelpers';
import {getActiveAuthUser} from '../../lib/betaSession';
import {getFirstName} from '../../lib/homeProfileHelpers';
import {computeProfileCompleteness, formatBirthPlaceDisplay} from '../../lib/validation';
import {formatTemplate, getAppCopy, LANGUAGE_REGISTRY} from '../../lib/i18n';
import {ASTROLOGER_CALL_OFFER} from '../../lib/pricingCatalog';
import {formatIstDateTime, isSafeHttpsUrl} from '../../lib/ics';
import {useAppStore} from '../../store/useAppStore';
import type {CallRequestRecord, LanguageCode} from '../../types/divtara';
import type {ClientPurchaseSummary, ClientSubscriptionSummary} from '../../types/v2BuildB';
import {
  SUPPORT_EMAIL,
  SUPPORT_REPLY_TIME,
  SUPPORT_WHATSAPP,
  SUPPORT_WHATSAPP_URL,
} from '../../../config/brand';
import {WhatsAppIcon} from '../WhatsAppIcon';
import {PWAInstallButton} from '../PWAInstallButton';
import {requestOpenProfileDeleteMode} from '../overlays/ProfileOverlay';
import {Icon} from '../SvgSprites';

type ReminderPrefKey = 'dailyNote' | 'guideCallUpdates' | 'windowOpeningAlerts';

const REMINDER_TYPES: readonly {
  key: ReminderPrefKey;
  label: string;
  desc: string;
}[] = [
  {
    key: 'dailyNote',
    label: 'Daily note',
    desc: 'Calm morning timing note at your chosen IST time',
  },
  {
    key: 'windowOpeningAlerts',
    label: 'Good window opens tomorrow',
    desc: 'Heads-up the day before a supportive window opens in your chosen area',
  },
  {
    key: 'guideCallUpdates',
    label: 'Guide call updates',
    desc: 'Slot confirmations, join link, and post-call notes',
  },
];

export const ServicesTab: React.FC = () => {
  const {
    state,
    initials,
    openTodayNote,
    openOverlay,
    openPlansOverlay,
    setTab,
    saveLanguagePreference,
    exportMyDataJson,
    enableDailyPushNotifications,
    updateNotificationPreference,
    refreshBillingCatalog,
    refreshFamilyOverview,
    showToast,
  } = useAppStore();
  const [pushBusy, setPushBusy] = useState(false);
  const [prefBusyKey, setPrefBusyKey] = useState<string | null>(null);
  const [purchases, setPurchases] = useState<ClientPurchaseSummary[]>([]);
  const [purchasesLoaded, setPurchasesLoaded] = useState(false);
  const [subscription, setSubscription] = useState<ClientSubscriptionSummary | null>(null);
  const [myBookings, setMyBookings] = useState<CallRequestRecord[]>([]);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [subActionBusy, setSubActionBusy] = useState<'cancel' | 'addon' | null>(null);

  const isHi = state.language === 'hi';
  const isHinglish = state.language === 'hinglish';
  const activeLanguages = LANGUAGE_REGISTRY.filter((entry) => entry.enabled);
  const subscriptionsEnabled =
    typeof state.billingCatalog?.subscriptionsEnabled === 'boolean'
      ? state.billingCatalog.subscriptionsEnabled
      : true;
  const creditStatus = getAskCreditStatus({
    billingState: state.billingCatalog?.state,
    serverRemainingToday: state.askState?.remainingToday,
  });

  useEffect(() => {
    let active = true;
    const user = getActiveAuthUser();
    if (!user) {
      setPurchasesLoaded(true);
      setMyBookings(state.callRequest ? [state.callRequest] : []);
      return;
    }
    void user
      .getIdToken()
      .then(async (token) => {
        const [purchRes, subRes, callsRes] = await Promise.all([
          api.listBillingPurchases(token).catch(() => ({purchases: []})),
          api.getCurrentSubscription(token).catch(() => ({subscription: null})),
          api.listMyCallRequests(token).catch(() => ({calls: []})),
        ]);
        if (active) {
          setPurchases(Array.isArray(purchRes.purchases) ? purchRes.purchases : []);
          setSubscription(subRes.subscription ?? null);
          const fetchedCalls = Array.isArray(callsRes.calls) ? callsRes.calls : [];
          if (fetchedCalls.length > 0) {
            setMyBookings(fetchedCalls);
          } else if (state.callRequest) {
            setMyBookings([state.callRequest]);
          } else {
            setMyBookings([]);
          }
          setPurchasesLoaded(true);
        }
      })
      .catch(() => {
        if (active) setPurchasesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [
    state.uid,
    state.billingCatalog?.state?.updatedAt,
    state.callRequest?.id,
    state.callRequest?.status,
    state.callRequest?.scheduledAt,
  ]);

  const handleCancelSubscription = async () => {
    const user = getActiveAuthUser();
    if (!user || subActionBusy) return;
    setSubActionBusy('cancel');
    try {
      const token = await user.getIdToken();
      const res = await api.cancelRazorpaySubscription(
        {subscriptionDocId: subscription?.id},
        token
      );
      setSubscription(res.subscription);
      setCancelDialogOpen(false);
      void refreshBillingCatalog();
      showToast(res.message);
    } catch (err) {
      showToast(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Could not cancel subscription right now.'
      );
    } finally {
      setSubActionBusy(null);
    }
  };

  const handleAddExtraMemberAddon = async () => {
    const user = getActiveAuthUser();
    if (!user || subActionBusy) return;
    const currentExtra = Math.max(
      0,
      subscription?.extraMembers ?? state.billingCatalog?.state?.extraMemberSlots ?? 0
    );
    if (currentExtra >= 3) {
      showToast('Maximum 6 family profiles already active.');
      return;
    }
    setSubActionBusy('addon');
    try {
      const token = await user.getIdToken();
      const res = await api.updateFamilySubscriptionAddon(
        {extraMembers: currentExtra + 1},
        token
      );
      setSubscription(res.subscription);
      void refreshBillingCatalog();
      void refreshFamilyOverview();
      showToast(res.message);
    } catch (err) {
      showToast(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Could not add extra family member right now.'
      );
    } finally {
      setSubActionBusy(null);
    }
  };

  const completenessPct = computeProfileCompleteness({
    name: state.name,
    phone: state.phone,
    birthDate: state.dob,
    birthTime: state.tob,
    timeConfidence: state.timeConfidence,
    birthPlace: state.birthPlace,
    gender: state.gender,
    relationshipStatus: state.relationshipStatus,
    occupation: state.occupation,
    currentCity: state.currentCity,
    email: state.email,
    language: state.language,
    dailyReportTime: state.dailyReportTime,
  });

  const prefs = state.notificationPrefs ?? {
    uid: state.uid || '',
    dailyNote: true,
    weeklyCheckIn: false,
    guideCallUpdates: true,
    windowOpeningAlerts: true,
    trackRecordFollowUp: false,
    checkInDayOfWeek: 0,
    quietHoursStartIst: '21:00',
    quietHoursEndIst: '08:00',
    updatedAt: null,
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    await enableDailyPushNotifications();
    setPushBusy(false);
  };

  const handleTogglePref = async (key: ReminderPrefKey, nextVal: boolean) => {
    setPrefBusyKey(key);
    await updateNotificationPreference(key, nextVal);
    setPrefBusyKey(null);
  };

  const placeLabel =
    formatBirthPlaceDisplay(state.birthPlace) || state.pob || (isHi ? 'जन्म स्थान' : 'Birth place');

  return (
    <div className="dv-page-shell dv-page-shell--wide" data-testid="you-tab-shell">
      <div
        className="pgt"
        style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px'}}
      >
        <div>
          <h1>{isHi ? 'आप' : 'You'}</h1>
          <p>
            {isHi
              ? 'प्रोफ़ाइल, आपकी कुंडली, भाषा और गोपनीयता'
              : 'Profile, your Kundli, language, reminders & privacy'}
          </p>
        </div>
      </div>

      {/* Prominent Profile Summary + Completeness + Edit Profile + Your Kundli */}
      <div className="dv-you-two-col">
        <div
          className="ns-glass"
          data-testid="you-profile-summary-card"
          style={{padding: '16px', display: 'grid', gap: '12px'}}
        >
          <div style={{display: 'flex', alignItems: 'center', gap: '13px'}}>
            <div
              className="av"
              style={{
                width: '52px',
                height: '52px',
                fontSize: '18px',
                background: 'linear-gradient(135deg, #F7B84F, #E8923A)',
                color: '#0E1030',
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div style={{minWidth: 0, flex: 1}}>
              <div
                style={{
                  fontFamily: 'var(--serif)',
                  fontSize: '19px',
                  color: 'var(--ns-ivory)',
                  lineHeight: 1.25,
                }}
              >
                {getFirstName(state.name, isHi ? 'मित्र' : 'Friend')}
              </div>
              <div style={{fontSize: '12.5px', color: 'var(--ns-muted)', marginTop: '2px'}}>
                {placeLabel}
                {state.phone ? ` · ${state.phone}` : ''}
              </div>
            </div>
            <span
              data-testid="you-profile-completeness-badge"
              className="tnum"
              style={{
                fontSize: '12px',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '999px',
                background: 'rgba(242, 169, 59, 0.16)',
                border: '1px solid rgba(242, 169, 59, 0.4)',
                color: 'var(--ns-gold)',
                flexShrink: 0,
              }}
            >
              {completenessPct}%
            </span>
          </div>

          {/* Completeness bar */}
          <div style={{display: 'grid', gap: '5px'}}>
            <div
              style={{
                height: '6px',
                borderRadius: '999px',
                background: 'rgba(255,255,255,0.1)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${completenessPct}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: 'linear-gradient(90deg, #F7B84F, #4FCB8A)',
                  transition: 'width 260ms ease',
                }}
              />
            </div>
            <div style={{fontSize: '11.5px', color: 'var(--ns-muted)'}}>
              {isHi
                ? `प्रोफ़ाइल पूर्णता ${completenessPct}% · पूरा विवरण आपके उत्तर और सटीक बनाता है`
                : `Profile ${completenessPct}% complete · optional details sharpen your readings`}
            </div>
          </div>

          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
            <button
              type="button"
              className="ns-gold-btn"
              data-testid="you-edit-profile-btn"
              onClick={() => openOverlay('profile')}
              style={{minHeight: '44px', fontSize: '13.5px'}}
            >
              {isHi ? 'प्रोफ़ाइल संपादित करें' : state.language === 'hinglish' ? 'Profile edit karein' : 'Edit profile'}
            </button>
            <button
              type="button"
              data-testid="you-kundli-btn"
              onClick={() => openOverlay('chart')}
              style={{
                minHeight: '44px',
                borderRadius: '14px',
                border: '1px solid rgba(242, 169, 59, 0.36)',
                background: 'rgba(255, 255, 255, 0.06)',
                color: 'var(--ns-ivory)',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isHi ? 'मेरी कुंडली' : state.language === 'hinglish' ? 'Meri kundli' : 'My kundli'}
            </button>
          </div>
        </div>

        {/* Answer Language Quick Switcher (persists to Firestore + localStorage) */}
        <div
          className="ns-glass"
          data-testid="you-language-card"
          style={{padding: '14px 16px', display: 'grid', gap: '9px'}}
        >
          <div
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              letterSpacing: '0.11em',
              textTransform: 'uppercase',
              color: 'var(--ns-gold)',
            }}
          >
            {isHi ? 'जवाब की भाषा' : state.language === 'hinglish' ? 'Answer language · Bhasha' : 'Answer language'}
          </div>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '7px'}}>
            {activeLanguages.map((entry) => {
              const code = entry.code as LanguageCode;
              const selected = state.language === code;
              const buttonLabel =
                state.language === 'en' && code === 'hi'
                  ? 'Hindi'
                  : entry.nativeLabel;
              return (
                <button
                  key={code}
                  type="button"
                  data-testid={`you-lang-${code}`}
                  aria-pressed={selected}
                  onClick={() => void saveLanguagePreference(code)}
                  style={{
                    minHeight: '44px',
                    borderRadius: '12px',
                    border: selected
                      ? '1.5px solid var(--ns-gold)'
                      : '1px solid rgba(255,255,255,0.14)',
                    background: selected
                      ? 'rgba(242, 169, 59, 0.2)'
                      : 'rgba(255,255,255,0.04)',
                    color: selected ? 'var(--ns-gold)' : 'var(--ns-ivory)',
                    fontSize: '13px',
                    fontWeight: selected ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {buttonLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Subscription Management Card */}
      {subscriptionsEnabled && (() => {
        const bState = state.billingCatalog?.state;
        const activePlan = bState?.activeSubscription ?? 'free';
        const effectiveStatus = subscription?.status ?? bState?.subscriptionStatus ?? null;
        const hasPaymentIssue = Boolean(
          subscription?.paymentIssue || bState?.subscriptionPaymentIssue || effectiveStatus === 'pending'
        );
        const cancelAtCycleEnd = Boolean(
          subscription?.cancelAtCycleEnd || bState?.subscriptionCancelAtCycleEnd || effectiveStatus === 'cancelled'
        );
        const renewalIso =
          subscription?.chargeAt ||
          subscription?.currentEnd ||
          bState?.subscriptionChargeAt ||
          bState?.subscriptionCurrentEnd ||
          bState?.subscriptionRenewsAt ||
          null;
        const formatRenewalDay = (iso?: string | null): string | null => {
          if (!iso) return null;
          const ms = Date.parse(iso);
          if (!Number.isFinite(ms)) return null;
          const dayNum = Number.parseInt(
            new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', day: 'numeric'}).format(
              new Date(ms)
            ),
            10
          );
          if (!Number.isFinite(dayNum)) return null;
          const mod100 = dayNum % 100;
          const suffix =
            mod100 >= 11 && mod100 <= 13
              ? 'th'
              : dayNum % 10 === 1
                ? 'st'
                : dayNum % 10 === 2
                  ? 'nd'
                  : dayNum % 10 === 3
                    ? 'rd'
                    : 'th';
          return `Renews on ${dayNum}${suffix} every month`;
        };
        const renewsLabel = subscription?.renewsDayLabel ?? formatRenewalDay(renewalIso);
        const endDateShort =
          renewalIso && Number.isFinite(Date.parse(renewalIso))
            ? new Date(renewalIso).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : null;
        const monthlyInr =
          subscription?.amountInr ??
          bState?.subscriptionMonthlyAmountInr ??
          (activePlan === 'family' ? 599 : activePlan === 'plus' ? 299 : 0);
        const extraMembers = subscription?.extraMembers ?? bState?.extraMemberSlots ?? 0;
        const subCredits = Math.max(0, bState?.subscriptionCredits ?? 0);
        const packCredits = Math.max(0, bState?.questionCredits ?? 0);
        const planDisplayTitle =
          activePlan === 'family'
            ? 'Divyantar Family'
            : activePlan === 'plus'
              ? 'Divyantar Plus'
              : 'Free plan';
        const isCancellable =
          (activePlan === 'plus' || activePlan === 'family') &&
          !cancelAtCycleEnd &&
          effectiveStatus !== 'halted' &&
          effectiveStatus !== 'completed';

        return (
          <div className="sec" style={{marginTop: '14px'}}>
            <div
              className="ns-glass fitwide"
              data-testid="you-subscription-card"
              style={{
                padding: '16px',
                display: 'grid',
                gap: '12px',
                borderColor: hasPaymentIssue
                  ? 'rgba(242, 169, 59, 0.55)'
                  : activePlan !== 'free'
                    ? 'rgba(79, 203, 138, 0.4)'
                    : 'rgba(255, 255, 255, 0.14)',
              }}
            >
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px'}}>
                <div>
                  <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                    {isHi ? 'आपका सब्सक्रिप्शन' : 'Your plan'}
                  </div>
                  <div style={{fontFamily: 'var(--serif)', fontSize: '20px', color: 'var(--ns-ivory)', marginTop: '2px'}}>
                    {planDisplayTitle}
                  </div>
                </div>
                {monthlyInr > 0 && activePlan !== 'free' && (
                  <div style={{textAlign: 'right'}}>
                    <div className="tnum" style={{fontSize: '17px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                      ₹{monthlyInr.toLocaleString('en-IN')}/mo
                    </div>
                    <div style={{fontSize: '11.5px', color: cancelAtCycleEnd ? '#F7B84F' : '#6FE3A5', fontWeight: 600}}>
                      {cancelAtCycleEnd
                        ? 'Cancelling at period end'
                        : hasPaymentIssue
                          ? 'Payment issue'
                          : 'Active'}
                    </div>
                  </div>
                )}
              </div>

              {hasPaymentIssue && (
                <div
                  role="alert"
                  data-testid="you-subscription-payment-issue-banner"
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'rgba(242, 169, 59, 0.16)',
                    border: '1px solid rgba(242, 169, 59, 0.55)',
                    color: '#F7B84F',
                    fontSize: '12.5px',
                    lineHeight: 1.45,
                  }}
                >
                  <strong>Payment issue:</strong> We couldn&apos;t process your latest renewal. Your plan stays active for a 3-day grace period while Razorpay retries. Please check your UPI Autopay or card mandate.
                </div>
              )}

              {activePlan !== 'free' ? (
                <div style={{display: 'grid', gap: '4px', fontSize: '13px', color: 'var(--ns-muted)'}}>
                  {cancelAtCycleEnd && endDateShort ? (
                    <div data-testid="you-subscription-renewal-label">
                      Access continues until <strong style={{color: 'var(--ns-ivory)'}}>{endDateShort}</strong>
                    </div>
                  ) : renewsLabel ? (
                    <div data-testid="you-subscription-renewal-label" style={{color: 'var(--ns-ivory)', fontWeight: 500}}>
                      {renewsLabel}
                    </div>
                  ) : null}
                  <div>
                    Monthly credits left: <strong className="tnum" style={{color: 'var(--ns-ivory)'}}>{subCredits}</strong>
                    {packCredits > 0 ? (
                      <> · One-time pack credits: <strong className="tnum" style={{color: 'var(--ns-ivory)'}}>{packCredits}</strong></>
                    ) : null}
                  </div>
                  {activePlan === 'family' && (
                    <div>
                      Family profiles: <strong className="tnum" style={{color: 'var(--ns-ivory)'}}>{3 + extraMembers}</strong>{' '}
                      {extraMembers > 0 ? `(3 included + ${extraMembers} extra)` : '(3 included)'}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{fontSize: '13px', color: 'var(--ns-muted)'}}>
                  Upgrade to Plus (₹299/mo) or Family (₹599/mo) for 12–40 monthly questions, 90-day Disha timing maps, and monthly reports.
                </div>
              )}

              <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
                {activePlan === 'free' && (
                  <button
                    type="button"
                    className="ns-gold-btn"
                    data-testid="you-upgrade-plan-btn"
                    style={{minHeight: '44px', padding: '0 16px', fontSize: '13.5px'}}
                    onClick={() => openPlansOverlay('parivaar')}
                  >
                    View Plus &amp; Family plans
                  </button>
                )}

                {activePlan === 'family' && extraMembers < 3 && !cancelAtCycleEnd && (
                  <button
                    type="button"
                    className="btn soft"
                    data-testid="you-add-family-member-addon-btn"
                    disabled={subActionBusy !== null}
                    style={{minHeight: '44px', fontSize: '13px'}}
                    onClick={() => void handleAddExtraMemberAddon()}
                  >
                    {subActionBusy === 'addon'
                      ? 'Adding…'
                      : 'Add family member (+₹99/mo)'}
                  </button>
                )}

                {isCancellable && (
                  <button
                    type="button"
                    className="btn danger-line"
                    data-testid="you-cancel-subscription-btn"
                    disabled={subActionBusy !== null}
                    style={{minHeight: '44px', fontSize: '13px'}}
                    onClick={() => setCancelDialogOpen(true)}
                  >
                    Cancel subscription
                  </button>
                )}
              </div>

              {cancelDialogOpen && (
                <div
                  role="dialog"
                  aria-label="Confirm subscription cancellation"
                  data-testid="you-cancel-subscription-confirm"
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    background: 'rgba(14, 16, 48, 0.92)',
                    border: '1px solid rgba(255, 138, 142, 0.45)',
                    display: 'grid',
                    gap: '10px',
                  }}
                >
                  <div style={{fontSize: '13.5px', fontWeight: 600, color: '#FF8A8E'}}>
                    Cancel your {planDisplayTitle} subscription?
                  </div>
                  <p style={{margin: 0, fontSize: '12.5px', color: 'var(--ns-muted)', lineHeight: 1.45}}>
                    Auto-renewal will stop immediately. You will keep full plan access until the end of your current paid cycle{endDateShort ? ` (${endDateShort})` : ''}, and any one-time question packs you bought stay intact.
                  </p>
                  <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                    <button
                      type="button"
                      className="btn danger"
                      data-testid="you-confirm-cancel-subscription-btn"
                      disabled={subActionBusy === 'cancel'}
                      onClick={() => void handleCancelSubscription()}
                      style={{minHeight: '42px', fontSize: '13px'}}
                    >
                      {subActionBusy === 'cancel' ? 'Cancelling…' : 'Yes, cancel at period end'}
                    </button>
                    <button
                      type="button"
                      className="btn soft"
                      disabled={subActionBusy === 'cancel'}
                      onClick={() => setCancelDialogOpen(false)}
                      style={{minHeight: '42px', fontSize: '13px'}}
                    >
                      Keep plan
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <div className="h2">
        {state.language === 'hi'
          ? 'आपका मार्गदर्शन'
          : state.language === 'hinglish'
            ? 'Aapka maargdarshan'
            : 'Your account'}
      </div>
      <div className="sec" style={{marginTop: '6px'}}>
        <div className="card lst fitwide">
          <button
            type="button"
            className="li"
            data-testid="you-family-entry-btn"
            onClick={() => openOverlay('family')}
          >
            <span className="ib">
              <Icon name="people" />
            </span>
            <span>
              <b>{getAppCopy(state.language).familyMenuRowTitle}</b>
              <span className="d">
                {state.familyOverview && state.familyOverview.members.length > 0
                  ? formatTemplate(getAppCopy(state.language).familyMenuRowSubCount, {
                      count: state.familyOverview.members.length,
                    })
                  : getAppCopy(state.language).familyMenuRowSubEmpty}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button
            type="button"
            className="li"
            data-testid="you-plans-entry-btn"
            onClick={() => openOverlay('plans')}
          >
            <span className="ib">
              <Icon name="star" />
            </span>
            <span>
              <b>
                {subscriptionsEnabled
                  ? state.language === 'hi'
                    ? 'प्लान और सवाल'
                    : state.language === 'hinglish'
                      ? 'Plan aur sawaal'
                      : 'Plan and questions'
                  : state.language === 'hi'
                    ? 'सवाल पैक और रिपोर्ट'
                    : state.language === 'hinglish'
                      ? 'Sawaal pack aur reports'
                      : 'Question packs and reports'}
              </b>
              <span className="d" data-testid="you-credits-summary">
                {subscriptionsEnabled
                  ? `${(state.billingCatalog?.state.activeSubscription ?? 'free').toUpperCase()} · ${formatAskCreditsLeft(creditStatus.remainingCredits, state.language)}`
                  : formatAskCreditsLeft(creditStatus.remainingCredits, state.language)}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button
            type="button"
            className="li"
            data-testid="you-guide-entry-btn"
            onClick={() => setTab('guide')}
          >
            <span className="ib">
              <Icon name="guide" />
            </span>
            <span>
              <b>
                {isHi
                  ? ASTROLOGER_CALL_OFFER.labelHi
                  : isHinglish
                    ? ASTROLOGER_CALL_OFFER.labelHinglish
                    : ASTROLOGER_CALL_OFFER.labelEn}
              </b>
              <span className="d">
                {isHi
                  ? `${ASTROLOGER_CALL_OFFER.priceSummaryHi} · अनुभवी ज्योतिषी के साथ 1-ऑन-1 सत्र`
                  : isHinglish
                    ? `${ASTROLOGER_CALL_OFFER.priceSummaryHinglish} · Anubhavi astrologer ke saath 1-on-1 session`
                    : `${ASTROLOGER_CALL_OFFER.priceSummaryEn} · One-on-one session on your chart`}
              </span>
            </span>
            <span className="chip">
              {ASTROLOGER_CALL_OFFER.priceFormatted}
            </span>
          </button>

          {/* My bookings section */}
          {myBookings.length > 0 && (
            <div
              className="card"
              data-testid="you-my-bookings-section"
              style={{marginTop: '8px', marginBottom: '8px', padding: '14px'}}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div className="lbl2" style={{margin: 0}}>
                  {isHi ? 'मेरी बुकिंग' : isHinglish ? 'Meri bookings' : 'My bookings'}
                </div>
                <button
                  type="button"
                  onClick={() => setTab('guide')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#F7B84F',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {isHi ? 'विवरण देखें' : isHinglish ? 'Details dekhein' : 'View details'}
                </button>
              </div>
              <div style={{display: 'grid', gap: '10px', marginTop: '10px'}}>
                {myBookings.slice(0, 5).map((booking) => {
                  const statusLabel =
                    booking.status === 'scheduled'
                      ? isHi
                        ? 'समय तय'
                        : isHinglish
                          ? 'Scheduled'
                          : 'Scheduled'
                      : booking.status === 'completed'
                        ? isHi
                          ? 'पूरा हुआ'
                          : isHinglish
                            ? 'Completed'
                            : 'Completed'
                        : booking.status === 'cancelled'
                          ? isHi
                            ? 'रद्द'
                            : isHinglish
                              ? 'Cancelled'
                              : 'Cancelled'
                          : isHi
                            ? 'बुक हुआ'
                            : isHinglish
                              ? 'Booked'
                              : 'Booked';
                  const payLabel =
                    booking.paymentStatus === 'paid'
                      ? isHi
                        ? `₹${(booking.paymentAmountInr ?? ASTROLOGER_CALL_OFFER.priceInr).toLocaleString('en-IN')} भुगतान हुआ`
                        : `INR ${(booking.paymentAmountInr ?? ASTROLOGER_CALL_OFFER.priceInr).toLocaleString('en-IN')} paid`
                      : booking.paymentStatus === 'entitlement'
                        ? isHi
                          ? 'पैक में शामिल'
                          : isHinglish
                            ? 'Pack mein shamil'
                            : 'Included in pack'
                        : null;
                  const safeJoin = isSafeHttpsUrl(booking.meetLink) ? booking.meetLink! : null;
                  return (
                    <div
                      key={booking.id}
                      data-testid={`my-booking-item-${booking.id}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'var(--soft)',
                        border: '1px solid var(--line)',
                        display: 'grid',
                        gap: '4px',
                        fontSize: '13px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <strong style={{color: 'var(--ink)'}}>
                          {isHi
                            ? '30 मिनट का ज्योतिषी सत्र'
                            : isHinglish
                              ? '30-minute astrologer session'
                              : '30-minute astrologer session'}
                        </strong>
                        <span className={`chip${booking.status === 'scheduled' ? ' g' : ''}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                        {isHi ? 'बुकिंग आईडी:' : 'Booking ID:'} {booking.id}
                        {payLabel ? ` · ${payLabel}` : ''}
                      </div>
                      {booking.scheduledAt ? (
                        <div
                          data-testid={`my-booking-scheduled-${booking.id}`}
                          style={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color: '#6FE3A5',
                            marginTop: '2px',
                          }}
                        >
                          {isHi
                            ? `तय समय: ${formatIstDateTime(booking.scheduledAt)}`
                            : isHinglish
                              ? `Confirmed time: ${formatIstDateTime(booking.scheduledAt)}`
                              : `Confirmed time: ${formatIstDateTime(booking.scheduledAt)}`}
                        </div>
                      ) : booking.status === 'requested' || booking.status === 'confirming' ? (
                        <div style={{fontSize: '12.5px', color: 'var(--ink)'}}>
                          {isHi
                            ? 'हम व्हाट्सऐप पर सटीक समय की पुष्टि करेंगे।'
                            : isHinglish
                              ? 'Hum WhatsApp par exact time confirm karenge.'
                              : "We'll confirm the exact time on WhatsApp."}
                        </div>
                      ) : null}
                      {booking.status === 'scheduled' && safeJoin && (
                        <div style={{marginTop: '4px'}}>
                          <a
                            href={safeJoin}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              color: '#F7B84F',
                              fontWeight: 600,
                              fontSize: '12.5px',
                              textDecoration: 'underline',
                            }}
                          >
                            {isHi ? 'कॉल लिंक खोलें' : isHinglish ? 'Call link kholein' : 'Open call link'}
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            className="li"
            data-testid="you-report-preview-btn"
            onClick={() => openOverlay('report_preview')}
          >
            <span className="ib">
              <Icon name="doc" />
            </span>
            <span>
              <b>Personal Timing Report</b>
              <span className="d">
                See what is inside + 1 live unlocked sample from your chart
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button
            type="button"
            className="li"
            data-testid="you-tell-us-more-btn"
            onClick={() => openOverlay('tell_us_more')}
          >
            <span className="ib">
              <Icon name="compass" />
            </span>
            <span>
              <b>Tell us more</b>
              <span className="d">
                Optional: rate your 5 life areas or add context to sharpen your guidance
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button type="button" className="li" onClick={() => openOverlay('focus')}>
            <span className="ib">
              <Icon name="compass" />
            </span>
            <span>
              <b>Your focus area</b>
              <span className="d">
                Switch between Career &amp; Work, Money, Love &amp; Family, Peace of Mind, or Health
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button type="button" className="li" onClick={() => openOverlay('personal_context')}>
            <span className="ib">
              <Icon name="doc" />
            </span>
            <span>
              <b>What Divyantar knows about you</b>
              <span className="d">View, edit, remove items, or export your data</span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button type="button" className="li" data-testid="you-privacy-delete-btn" onClick={() => openOverlay('profile')}>
            <span className="ib">
              <Icon name="people" />
            </span>
            <span>
              <b>
                {isHi
                  ? 'गोपनीयता और डेटा हटाएं'
                  : state.language === 'hinglish'
                    ? 'Privacy & delete data'
                    : 'Privacy & delete data'}
              </b>
              <span className="d">
                {isHi
                  ? 'जन्म विवरण, मोबाइल OTP बदलाव और डेटा हटाना'
                  : 'Birth details, mobile OTP change, language & DPDP delete'}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button
            type="button"
            className="li"
            data-testid="you-delete-account-btn"
            onClick={() => {
              requestOpenProfileDeleteMode();
              openOverlay('profile');
            }}
          >
            <span className="ib" style={{color: '#FF8A8E'}}>
              <Icon name="lock" />
            </span>
            <span>
              <b style={{color: '#FF8A8E'}}>
                {isHi ? 'मेरा अकाउंट हटाएं' : 'Delete my account'}
              </b>
              <span className="d">
                {isHi
                  ? 'OTP सत्यापन के साथ अपना खाता और डेटा स्थायी रूप से मिटाएं'
                  : 'Permanently erase your account with OTP verification'}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <div
            className="li"
            data-testid="you-help-support-link"
            style={{display: 'flex', alignItems: 'center', gap: '12px'}}
          >
            <span className="ib">
              <Icon name="guide" />
            </span>
            <span style={{flex: 1, minWidth: 0}}>
              <a
                href="/contact"
                style={{textDecoration: 'none', color: 'inherit', display: 'block'}}
              >
                <b>{isHi ? 'मदद और सहायता (Help & support)' : 'Help & support'}</b>
              </a>
              <span className="d" style={{display: 'block'}}>
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  style={{color: 'inherit', textDecoration: 'underline', fontWeight: 600}}
                >
                  {SUPPORT_EMAIL}
                </a>
                {' · '}
                {SUPPORT_REPLY_TIME}
              </span>
            </span>
            <a
              href="/contact"
              aria-label="Open Contact & Support page"
              style={{color: 'inherit', textDecoration: 'none', display: 'inline-flex', alignItems: 'center'}}
            >
              <Icon name="chev" />
            </a>
          </div>

          {SUPPORT_WHATSAPP.trim().length > 0 && (
            <a
              className="li"
              data-testid="you-whatsapp-support-row"
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{textDecoration: 'none', color: 'inherit'}}
            >
              <span className="ib">
                <WhatsAppIcon size={18} />
              </span>
              <span>
                <b>{isHi ? 'WhatsApp सहायता (WhatsApp support)' : 'WhatsApp support'}</b>
                <span className="d">
                  {SUPPORT_WHATSAPP} · {SUPPORT_REPLY_TIME}
                </span>
              </span>
              <span>
                <Icon name="chev" />
              </span>
            </a>
          )}

          <button type="button" className="li" data-testid="you-help-btn" onClick={() => openOverlay('engine')}>
            <span className="ib">
              <Icon name="guide" />
            </span>
            <span>
              <b>{isHi ? 'मदद और सहायता' : state.language === 'hinglish' ? 'Help & guide' : 'Help'}</b>
              <span className="d">
                {isHi
                  ? 'आपकी सलाह कैसे बनती है, अक्सर पूछे जाने वाले सवाल और सहायता'
                  : 'How your advice is made, accuracy notes & support'}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>

          <button type="button" className="li" onClick={() => void exportMyDataJson()}>
            <span className="ib">
              <Icon name="doc" />
            </span>
            <span>
              <b>{isHi ? 'मेरा सारा डेटा डाउनलोड करें (JSON)' : 'Export all my data (JSON)'}</b>
              <span className="d">
                {isHi ? 'अपने रिकॉर्ड की कॉपी डाउनलोड करें' : 'Download a portable copy of your records'}
              </span>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>
        </div>
      </div>

      {/* Push-only Reminders & Quiet Hours */}
      <div className="h2">Reminders &amp; quiet hours</div>
      <div className="sec" style={{marginTop: '6px'}}>
        <div className="card fitwide" data-testid="push-preferences-card">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div className="ct" style={{fontSize: '15.5px'}}>
                Web push &amp; in-app reminders
              </div>
              <div className="cs" style={{margin: '2px 0 0', fontSize: '12.5px'}}>
                Quiet hours always respected: 9 PM – 8 AM IST. If browser push is off, reminders appear calmly inside the app.
              </div>
            </div>
            <span className="chip tnum">9 PM – 8 AM IST</span>
          </div>

          <div style={{marginTop: '12px'}}>
            {state.pushOptedIn ? (
              <span className="chip ok">Browser push enabled</span>
            ) : (
              <button
                type="button"
                className="btn soft"
                disabled={pushBusy}
                style={{minHeight: '44px'}}
                onClick={() => void handleEnablePush()}
              >
                {pushBusy
                  ? isHi
                    ? 'पुश चालू हो रहा है…'
                    : 'Enabling push…'
                  : isHi
                    ? 'ब्राउज़र रिमाइंडर चालू करें'
                    : 'Enable browser push notifications'}
              </button>
            )}
          </div>

          <div style={{display: 'grid', gap: '8px', marginTop: '14px'}}>
            {REMINDER_TYPES.map((item) => {
              const checked = Boolean(prefs[item.key]);
              return (
                <label
                  key={item.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--line)',
                    background: 'rgba(255,255,255,0.04)',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)'}}>
                      {item.label}
                    </div>
                    <div style={{fontSize: '12px', color: 'var(--mut)'}}>{item.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={prefBusyKey === item.key}
                    onChange={(e) => void handleTogglePref(item.key, e.target.checked)}
                    aria-label={item.label}
                    style={{width: '20px', height: '20px', accentColor: '#F2A93B', flexShrink: 0}}
                  />
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <div className="h2">Included free</div>
      <div className="sec" style={{marginTop: '6px'}}>
        <div className="card lst fitwide">
          <button type="button" className="li" onClick={openTodayNote}>
            <span className="ib">
              <Icon name="sun" />
            </span>
            <span>
              <b>Daily note</b>
              <span className="d">A fresh timing note every morning</span>
            </span>
            <span className="chip ok">Free</span>
          </button>

          <button type="button" className="li" onClick={() => openOverlay('chart')}>
            <span className="ib">
              <Icon name="chart" />
            </span>
            <span>
              <b>Your birth chart (Kundli)</b>
              <span className="d">Plain-language chart facts &amp; life periods</span>
            </span>
            <span className="chip ok">Free</span>
          </button>
        </div>
      </div>

      {/* Purchase history */}
      <div className="h2">{isHi ? 'खरीदारी इतिहास' : 'Purchase history'}</div>
      <div className="sec" style={{marginTop: '6px'}}>
        <div
          className="ns-glass"
          data-testid="you-purchase-history"
          style={{padding: '14px 16px', display: 'grid', gap: '10px'}}
        >
          {!purchasesLoaded ? (
            <div style={{fontSize: '13px', color: 'var(--ns-muted)'}}>
              {isHi ? 'लोड हो रहा है…' : 'Loading purchase history…'}
            </div>
          ) : purchases.length === 0 ? (
            <div style={{fontSize: '13px', color: 'var(--ns-muted)'}}>
              {isHi
                ? 'अभी तक कोई खरीदारी नहीं हुई है।'
                : 'No completed purchases yet.'}
            </div>
          ) : (
            purchases.map((p) => {
              const statusLabel =
                p.status === 'paid'
                  ? 'Paid'
                  : p.status === 'refunded'
                    ? 'Refunded'
                    : p.status === 'failed'
                      ? 'Failed'
                      : 'Pending';
              const statusColor =
                p.status === 'paid'
                  ? '#6FE3A5'
                  : p.status === 'refunded'
                    ? '#F7B84F'
                    : p.status === 'failed'
                      ? '#F87171'
                      : '#B9BBDD';
              const dateStr = new Date(p.paidAt || p.createdAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              });
              return (
                <div
                  key={p.purchaseId}
                  data-testid={`purchase-row-${p.purchaseId}`}
                  style={{
                    display: 'grid',
                    gap: '4px',
                    paddingBottom: '10px',
                    borderBottom: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <span style={{fontSize: '14px', fontWeight: 600, color: 'var(--ns-ivory)'}}>
                      {p.productTitle}
                      {p.mode === 'test' ? ' (Test)' : ''}
                    </span>
                    <span
                      className="tnum"
                      style={{fontSize: '14px', fontWeight: 700, color: 'var(--ns-gold)'}}
                    >
                      ₹{p.amountInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12px',
                      color: 'var(--ns-muted)',
                    }}
                  >
                    <span>{dateStr}</span>
                    <span style={{fontWeight: 700, color: statusColor}}>{statusLabel}</span>
                  </div>
                  {p.razorpayPaymentId && (
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--ns-muted)',
                        fontFamily: 'monospace',
                        wordBreak: 'break-all',
                      }}
                    >
                      Payment ID: {p.razorpayPaymentId}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="sec">
        <PWAInstallButton variant="card" />
        <button
          type="button"
          className="lnk"
          style={{justifySelf: 'center'}}
          onClick={() => openOverlay('engine')}
        >
          How your advice is made
        </button>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '14px',
            marginTop: '6px',
            fontSize: '12px',
            color: 'var(--mut)',
          }}
        >
          <a href="/terms" style={{color: 'inherit', textDecoration: 'underline'}}>Terms</a>
          <a href="/privacy" style={{color: 'inherit', textDecoration: 'underline'}}>Privacy</a>
          <a href="/refund-policy" style={{color: 'inherit', textDecoration: 'underline'}}>Refund policy</a>
          <a href="/contact" style={{color: 'inherit', textDecoration: 'underline'}}>Contact</a>
        </div>
      </div>
    </div>
  );
};
