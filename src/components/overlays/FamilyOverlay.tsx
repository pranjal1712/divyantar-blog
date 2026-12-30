import React, {useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {getActiveAuthUser} from '../../lib/betaSession';
import {formatDdmmyyyyAutoSlash, parseDdmmyyyyToIso} from '../../lib/validation';
import {formatSingleBestTogetherDay, getFirstName, safeRenderText} from '../../lib/homeProfileHelpers';
import {useAppStore} from '../../store/useAppStore';
import type {BirthPlace, TimeConfidence} from '../../types/divtara';
import type {
  CoupleCompatibilityView,
  FamilyRelation,
  WindowStatusKey,
} from '../../types/v2BuildB';
import {PlaceAutocomplete} from '../PlaceAutocomplete';
import {OverlayTopBar} from './OverlayTopBar';

type FamilyScreenMode = 'list' | 'add' | 'couple';

const RELATION_CHIPS: Array<{value: FamilyRelation; label: string; labelHi: string}> = [
  {value: 'partner', label: 'Partner / Spouse', labelHi: 'जीवनसाथी / पार्टनर'},
  {value: 'mother', label: 'Mother', labelHi: 'माँ'},
  {value: 'father', label: 'Father', labelHi: 'पिता'},
  {value: 'child', label: 'Child', labelHi: 'बच्चा'},
  {value: 'sibling', label: 'Sibling', labelHi: 'भाई / बहन'},
  {value: 'other', label: 'Other', labelHi: 'अन्य'},
];

function isPartnerOrSpouseRelation(rel: string | undefined | null): boolean {
  return rel === 'partner' || rel === 'spouse';
}

const STATUS_DOT: Record<WindowStatusKey, string> = {
  good: '#4FCB8A',
  prepare: '#F0B44C',
  careful: '#E5484D',
};

const cardStyle: React.CSSProperties = {
  background: 'rgba(19, 26, 46, 0.88)',
  border: '1px solid rgba(255, 255, 255, 0.1)',
  borderRadius: '18px',
  padding: '16px',
  color: '#F7F4EC',
};

export const FamilyOverlay: React.FC = () => {
  const {
    state,
    closeOverlay,
    openOverlay,
    setTab,
    setSelectedProfileId,
    setPendingAskQuestion,
    refreshFamilyOverview,
    addFamilyMemberAction,
    removeFamilyMemberAction,
    purchaseBillingItemAction,
  } = useAppStore();

  const isHi = state.language === 'hi';
  const isHinglish = state.language === 'hinglish';
  const [mode, setMode] = useState<FamilyScreenMode>(
    state.familyInitialView === 'add' ? 'add' : 'list'
  );
  const [coupleView, setCoupleView] = useState<CoupleCompatibilityView | null>(null);
  const [loadingCouple, setLoadingCouple] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // Add Member Form State (NO pre-filled birth time!)
  const [relation, setRelation] = useState<FamilyRelation>('partner');
  const [memberName, setMemberName] = useState('');
  const [dobText, setDobText] = useState('');
  const [birthTime, setBirthTime] = useState('');
  const [timeUnknown, setTimeUnknown] = useState(false);
  const [placeText, setPlaceText] = useState('');
  const [birthPlace, setBirthPlace] = useState<BirthPlace | null>(null);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState(false);

  const overview = state.familyOverview;

  useEffect(() => {
    void refreshFamilyOverview();
  }, [refreshFamilyOverview]);

  const openCoupleForMember = async (memberId: string) => {
    const user = getActiveAuthUser();
    if (!user) return;
    setMode('couple');
    setLoadingCouple(true);
    setCoupleView(null);
    try {
      const idToken = await user.getIdToken();
      const view = await api.getCoupleView(memberId, state.language, idToken);
      setCoupleView(view);
    } catch {
      setCoupleView(null);
    } finally {
      setLoadingCouple(false);
    }
  };

  useEffect(() => {
    if (state.familyInitialView === 'couple' && mode === 'list') {
      const partner = (overview?.members ?? []).find((m) => isPartnerOrSpouseRelation(m.relation));
      if (partner) {
        void openCoupleForMember(partner.id);
      }
    }
  }, [state.familyInitialView, overview?.members]);

  useEffect(() => {
    if (typeof window === 'undefined' || mode === 'list') return;
    try {
      window.history.pushState({divyantarFamilyMode: mode}, '', window.location.pathname + window.location.search);
    } catch {
      // ignore sandbox limits
    }
    const onPop = (ev: PopStateEvent) => {
      if (!ev.state?.divyantarFamilyMode) {
        setMode('list');
      }
    };
    window.addEventListener('popstate', onPop, true);
    return () => window.removeEventListener('popstate', onPop, true);
  }, [mode]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLimitHit(false);

    if (!memberName.trim()) {
      setFormError(isHi ? 'कृपया नाम लिखें।' : 'Please enter their name.');
      return;
    }
    const isoDob = parseDdmmyyyyToIso(dobText);
    if (!isoDob) {
      setFormError(isHi ? 'जन्म तिथि DD/MM/YYYY फॉर्मेट में लिखें।' : 'Enter birth date as DD/MM/YYYY.');
      return;
    }
    if (!birthPlace) {
      setFormError(isHi ? 'कृपया जन्म स्थान चुनें।' : 'Please select a birth place from suggestions.');
      return;
    }
    if (!consent) {
      setFormError(
        isHi
          ? 'कृपया पुष्टि करें कि आपके पास उनकी जन्म जानकारी जोड़ने की अनुमति है।'
          : 'Please tick the permission checkbox before adding.'
      );
      return;
    }

    const effectiveTimeUnknown = timeUnknown || !birthTime.trim();
    const timeConfidence: TimeConfidence = effectiveTimeUnknown ? 'unknown' : 'exact';
    setSubmitting(true);
    const res = await addFamilyMemberAction({
      relation,
      name: memberName.trim(),
      birthDate: isoDob,
      birthTime: effectiveTimeUnknown ? null : birthTime.trim(),
      timeConfidence,
      birthPlace,
      consent: true,
    });
    setSubmitting(false);

    if (res.ok) {
      setMemberName('');
      setDobText('');
      setBirthTime('');
      setTimeUnknown(false);
      setPlaceText('');
      setBirthPlace(null);
      setConsent(false);
      setMode('list');
    } else {
      setFormError(res.error);
      if (res.error.toLowerCase().includes('limit') || res.error.toLowerCase().includes('slot')) {
        setLimitHit(true);
      }
    }
  };

  const handleAskAboutUs = (memberId: string, partnerName: string) => {
    const ownerFirst = getFirstName(state.name, 'Me');
    const partnerFirst = getFirstName(partnerName, partnerName);
    setSelectedProfileId(`couple:${memberId}`);
    setPendingAskQuestion(
      isHi
        ? `मेरे और ${partnerFirst} के रिश्ते और आने वाले समय के बारे में बताएं।`
        : `Hum dono (${ownerFirst} aur ${partnerFirst}) ka 2027 aur rishta kaisa rahega?`
    );
    closeOverlay();
    setTab('ask');
  };

  const handleAskForMember = (memberId: string) => {
    setSelectedProfileId(memberId);
    closeOverlay();
    setTab('ask');
  };

  const handleUnlockCoupleReport = async () => {
    const res = await purchaseBillingItemAction('report_couple', {
      partnerId: coupleView?.memberId,
    });
    if (res.ok && coupleView) {
      await openCoupleForMember(coupleView.memberId);
    }
  };

  return (
    <div
      className="ov ns-screen-enter"
      data-testid="family-overlay"
      style={{background: '#0E1030', color: '#FBF5E6'}}
    >
      <OverlayTopBar
        title={
          mode === 'add'
            ? isHi
              ? 'परिवार सदस्य जोड़ें'
              : isHinglish
                ? 'Naya member jodein'
                : 'Add Family Member'
            : mode === 'couple'
              ? isHi
                ? 'हम दोनों · गुण मिलान'
                : isHinglish
                  ? 'Hum dono · Guna Milan (/36)'
                  : 'Us Two · Guna Milan (/36)'
              : isHi
                ? 'परिवार (Parivaar)'
                : 'Parivaar'
        }
        onBack={() => {
          if (mode !== 'list') {
            setMode('list');
          } else {
            closeOverlay();
          }
        }}
      />

      <div
        className="ov-body"
        style={{
          padding: '14px 16px 90px',
          display: 'grid',
          gap: '14px',
          maxWidth: '640px',
          margin: '0 auto',
          width: '100%',
        }}
      >
        {/* LIST VIEW */}
        {mode === 'list' && (
          <>
            {/* Plan Slots Header */}
            <div style={cardStyle}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px'}}>
                <div>
                  <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                    {isHi ? 'परिवार स्लॉट' : 'Parivaar Slots'}
                  </div>
                  <div style={{fontSize: '16px', fontWeight: 700, marginTop: '2px'}}>
                    {overview
                      ? `${overview.usedSlotsIncludingCooldown} / ${overview.maxAllowedForPlan} slots used`
                      : '1 family member included'}
                  </div>
                  {state.billingCatalog?.subscriptionsEnabled && (
                    <div style={{fontSize: '12px', color: '#A7B0C6', marginTop: '2px'}}>
                      {isHi
                        ? 'Free में 1 सदस्य · Family प्लान में आप + 3 · अतिरिक्त ₹99/माह (अधिकतम 6)।'
                        : 'Free = 1 member · Family plan = You + 3 · Extra ₹99/member (max 6).'}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="family-open-add-btn"
                  onClick={() => {
                    if (overview && !overview.canAddMore) {
                      openOverlay('plans');
                    } else {
                      setMode('add');
                    }
                  }}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '12px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #F2A93B, #E08E22)',
                    color: '#0B1020',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {overview && !overview.canAddMore
                    ? isHi
                      ? 'स्लॉट बढ़ाएं'
                      : 'Upgrade slots'
                    : isHi
                      ? '+ सदस्य जोड़ें'
                      : '+ Add member'}
                </button>
              </div>

              {overview && overview.pendingCooldownSlots.length > 0 && (
                <div
                  style={{
                    marginTop: '10px',
                    padding: '9px 11px',
                    borderRadius: '10px',
                    background: 'rgba(240,180,76,0.12)',
                    border: '1px solid rgba(240,180,76,0.3)',
                    fontSize: '12px',
                    color: '#F0B44C',
                  }}
                >
                  {overview.pendingCooldownSlots.length} removed slot(s) in 30-day cooldown (reusable after{' '}
                  {overview.pendingCooldownSlots[0].reusableAfter.slice(0, 10)}).
                </div>
              )}
            </div>

            {/* Member Avatars & Actions */}
            {overview && overview.members.length > 0 ? (
              <div style={cardStyle}>
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {isHi ? 'आपके परिवार के सदस्य' : 'Your Parivaar'}
                </div>
                <div style={{display: 'grid', gap: '10px'}}>
                  {overview.members.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        padding: '12px',
                        borderRadius: '14px',
                        background: 'rgba(11,16,32,0.72)',
                        border: '1px solid rgba(255,255,255,0.08)',
                        display: 'grid',
                        gap: '10px',
                      }}
                    >
                      <div style={{display: 'flex', alignItems: 'center', gap: '10px'}}>
                        <div
                          style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '50%',
                            background: 'linear-gradient(135deg, #F2A93B, #9A6E24)',
                            color: '#0B1020',
                            fontWeight: 800,
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: '15px',
                            flexShrink: 0,
                          }}
                        >
                          {m.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div style={{flex: 1, minWidth: 0}}>
                          <div style={{fontSize: '14px', fontWeight: 700}}>
                            {m.name}{' '}
                            <span style={{fontSize: '11px', color: '#F2A93B', fontWeight: 600}}>
                              · {m.relation}
                            </span>
                          </div>
                          <div style={{fontSize: '12px', color: '#A7B0C6'}}>
                            {m.chartSummary
                              ? [
                                  safeRenderText(m.chartSummary.moonSign),
                                  safeRenderText(m.chartSummary.moonNakshatra),
                                  safeRenderText(m.chartSummary.dashaLabel),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : safeRenderText(m.birthPlace?.city)}
                          </div>
                        </div>
                      </div>

                      <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                        {isPartnerOrSpouseRelation(m.relation) && (
                          <button
                            type="button"
                            data-testid={`family-couple-btn-${m.id}`}
                            onClick={() => void openCoupleForMember(m.id)}
                            style={{
                              minHeight: '44px',
                              padding: '8px 14px',
                              borderRadius: '12px',
                              border: '1px solid rgba(242,169,59,0.45)',
                              background: 'rgba(242,169,59,0.14)',
                              color: '#F2A93B',
                              fontSize: '12.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            ✦ {isHi ? 'हम दोनों · कपल मैच (/36)' : 'Us two · Couple match (/36)'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAskForMember(m.id)}
                          style={{
                            minHeight: '44px',
                            padding: '8px 14px',
                            borderRadius: '12px',
                            border: '1px solid rgba(255,255,255,0.16)',
                            background: 'rgba(255,255,255,0.06)',
                            color: '#F7F4EC',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {isHi ? `${m.name} के लिए पूछें` : isHinglish ? `${m.name} ke liye poochein` : `Ask for ${m.name}`}
                        </button>
                        {confirmRemoveId === m.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRemoveId(null);
                              void removeFamilyMemberAction(m.id);
                            }}
                            style={{
                              minHeight: '44px',
                              padding: '8px 13px',
                              borderRadius: '12px',
                              border: '1px solid rgba(229,72,77,0.5)',
                              background: 'rgba(229,72,77,0.2)',
                              color: '#FF9B9E',
                              fontSize: '12.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {isHi ? 'हटाने की पुष्टि करें (30 दिन)' : 'Confirm remove (30d cooldown)'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(m.id)}
                            style={{
                              minHeight: '44px',
                              padding: '8px 12px',
                              borderRadius: '12px',
                              border: '1px solid rgba(255,255,255,0.12)',
                              background: 'transparent',
                              color: '#A7B0C6',
                              fontSize: '12.5px',
                              cursor: 'pointer',
                            }}
                          >
                            {isHi ? 'हटाएं' : 'Remove'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{...cardStyle, textAlign: 'center', display: 'grid', gap: '8px'}}>
                <div style={{fontSize: '15px', fontWeight: 700}}>
                  {isHi ? 'अपना पहला सदस्य जोड़ें (मुफ़्त)' : 'Add your first family member free'}
                </div>
                <div style={{fontSize: '13px', color: '#A7B0C6'}}>
                  {isHi
                    ? 'एक साथ 15-दिन की पट्टी, Together दिन और अष्टकूट (/36) मिलान देखने के लिए पार्टनर या परिवार के सदस्य जोड़ें।'
                    : 'Add your partner, parent, or child to see aligned 15-day strips, Together days, and Ashtakoot /36 matching.'}
                </div>
              </div>
            )}

            {/* 15-Day Strips + Together Row — C2: only render when at least 1 family member exists */}
            {overview && overview.members.length >= 1 && overview.strips.length > 1 && (
              <div style={cardStyle} data-testid="family-together-strips">
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '4px'}}>
                  {isHi ? 'अगले 15 दिन — एक साथ (Together)' : 'Next 15 Days — Family & Together Strip'}
                </div>
                <div style={{fontSize: '12px', color: '#A7B0C6', marginBottom: '12px'}}>
                  {isHi
                    ? 'Together पंक्ति तभी हरी होती है जब हर सदस्य का दिन अच्छा हो।'
                    : 'The Together row is green only when every member’s day is green.'}
                </div>

                <div style={{display: 'grid', gap: '10px'}}>
                  {overview.strips.map((strip) => (
                    <div key={strip.profileId} style={{display: 'grid', gap: '4px'}}>
                      <div style={{fontSize: '12px', fontWeight: 600, color: '#CFD6EA'}}>
                        {strip.name}
                      </div>
                      <div style={{display: 'grid', gridTemplateColumns: 'repeat(15, 1fr)', gap: '3px'}}>
                        {strip.days.slice(0, 15).map((d) => (
                          <div
                            key={d.dateIst}
                            title={`${d.dateShort}: ${d.statusLabel}`}
                            style={{
                              height: '18px',
                              borderRadius: '4px',
                              background: STATUS_DOT[d.status],
                              opacity: 0.9,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}

                  {/* Together Row */}
                  <div
                    style={{
                      paddingTop: '8px',
                      borderTop: '1px solid rgba(255,255,255,0.1)',
                      display: 'grid',
                      gap: '4px',
                    }}
                  >
                    <div style={{fontSize: '12px', fontWeight: 800, color: '#F2A93B'}}>
                      ✦ {isHi ? 'एक साथ (Together)' : 'Together (All Green)'}
                    </div>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(15, 1fr)', gap: '3px'}}>
                      {overview.togetherRow.slice(0, 15).map((d) => (
                        <div
                          key={d.dateIst}
                          title={`${d.dateShort}: ${d.statusLabel}`}
                          style={{
                            height: '20px',
                            borderRadius: '5px',
                            background: d.allGreen ? '#4FCB8A' : STATUS_DOT[d.status],
                            border: d.allGreen ? '1px solid #F7F4EC' : 'none',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Best days together */}
                {overview.bestDaysTogether.length > 0 && (
                  <div style={{marginTop: '12px', display: 'grid', gap: '6px'}}>
                    <div style={{fontSize: '12px', fontWeight: 700, color: '#4FCB8A'}}>
                      {isHi ? 'साथ के सबसे अच्छे दिन' : 'Best days together'}
                    </div>
                    <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                      {overview.bestDaysTogether.map((day) => (
                        <span
                          key={day.dateIst}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            background: 'rgba(79,203,138,0.16)',
                            border: '1px solid rgba(79,203,138,0.4)',
                            color: '#4FCB8A',
                            fontSize: '12px',
                            fontWeight: 700,
                          }}
                        >
                          {formatSingleBestTogetherDay(day, state.language)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ADD MEMBER VIEW */}
        {mode === 'add' && (
          <form onSubmit={(e) => void handleAddSubmit(e)} style={{...cardStyle, display: 'grid', gap: '14px'}} data-testid="add-family-member-form">
            <div>
              <div style={{fontSize: '12px', fontWeight: 700, color: '#A7B0C6', marginBottom: '8px'}}>
                {isHi ? 'रिश्ता चुनें' : 'Relation'}
              </div>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: '7px'}}>
                {RELATION_CHIPS.map((chip) => {
                  const active = relation === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      onClick={() => setRelation(chip.value)}
                      style={{
                        minHeight: '44px',
                        padding: '8px 14px',
                        borderRadius: '999px',
                        border: active ? '1.5px solid #F2A93B' : '1px solid rgba(255,255,255,0.16)',
                        background: active ? 'rgba(242,169,59,0.2)' : 'rgba(11,16,32,0.7)',
                        color: active ? '#F2A93B' : '#CFD6EA',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isHi ? chip.labelHi : chip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label style={{display: 'block', fontSize: '12px', fontWeight: 700, color: '#A7B0C6', marginBottom: '5px'}}>
                {isHi ? 'नाम' : 'Name'}
              </label>
                <input
                  type="text"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder={isHi ? 'जैसे: रिया' : 'e.g. Riya'}
                  style={{
                    width: '100%',
                    minHeight: '46px',
                    padding: '11px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.18)',
                    background: 'rgba(11,16,32,0.85)',
                    color: '#F7F4EC',
                    fontSize: '16px',
                  }}
                />
              </div>

              <div>
                <label style={{display: 'block', fontSize: '12px', fontWeight: 700, color: '#A7B0C6', marginBottom: '5px'}}>
                  {isHi ? 'जन्म तिथि (DD/MM/YYYY)' : 'Birth Date (DD/MM/YYYY)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={dobText}
                  onChange={(e) => setDobText(formatDdmmyyyyAutoSlash(e.target.value))}
                  placeholder="DD/MM/YYYY"
                  maxLength={10}
                  style={{
                    width: '100%',
                    minHeight: '46px',
                    padding: '11px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.18)',
                    background: 'rgba(11,16,32,0.85)',
                    color: '#F7F4EC',
                    fontSize: '16px',
                  }}
                />
              </div>

              <div>
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px'}}>
                  <label style={{fontSize: '12px', fontWeight: 700, color: '#A7B0C6'}}>
                    {isHi ? 'जन्म समय (वैकल्पिक)' : 'Birth Time (leave blank if unsure)'}
                  </label>
                  <label style={{display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#F2A93B', cursor: 'pointer', minHeight: '44px'}}>
                    <input
                      type="checkbox"
                      checked={timeUnknown}
                      onChange={(e) => {
                        setTimeUnknown(e.target.checked);
                        if (e.target.checked) setBirthTime('');
                      }}
                    />
                    {isHi ? 'समय पता नहीं' : 'Time unknown'}
                  </label>
                </div>
                {!timeUnknown && (
                  <input
                    type="time"
                    data-testid="add-member-birth-time"
                    value={birthTime}
                    onChange={(e) => setBirthTime(e.target.value)}
                    style={{
                      width: '100%',
                      minHeight: '46px',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      border: '1px solid rgba(255,255,255,0.18)',
                      background: 'rgba(11,16,32,0.85)',
                      color: '#F7F4EC',
                      fontSize: '16px',
                    }}
                  />
                )}
              </div>

            <div style={{position: 'relative', zIndex: 30}}>
              <PlaceAutocomplete
                id="family-member-place"
                label={isHi ? 'जन्म स्थान' : 'Birth Place'}
                value={placeText}
                selectedPlace={birthPlace}
                onTextChange={(t) => {
                  setPlaceText(t);
                  if (birthPlace) setBirthPlace(null);
                  if (formError) setFormError(null);
                }}
                onSelectPlace={(p) => {
                  setBirthPlace(p);
                  setPlaceText(`${p.city}${p.state ? `, ${p.state}` : ''}`);
                  if (formError) setFormError(null);
                }}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                fontSize: '12.5px',
                color: '#CFD6EA',
                lineHeight: 1.45,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                style={{marginTop: '3px'}}
              />
              <span>
                {isHi
                  ? 'मेरे पास इस सदस्य की जन्म जानकारी जोड़ने की अनुमति है (जन्म विवरण 24 घंटे बाद लॉक हो जाएगा)।'
                  : 'I have their permission to add their birth details. Birth details lock 24 hours after saving.'}
              </span>
            </label>

            {formError && (
              <div style={{fontSize: '12.5px', color: '#FF9B9E', display: 'grid', gap: '8px', position: 'relative', zIndex: 1}}>
                <div>{formError}</div>
                {limitHit && (
                  <button
                    type="button"
                    onClick={() => openOverlay('plans')}
                    style={{
                      padding: '9px 12px',
                      borderRadius: '10px',
                      border: '1px solid #F2A93B',
                      background: 'rgba(242,169,59,0.16)',
                      color: '#F2A93B',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Upgrade to Family (₹599/mo) or add Extra member (₹99/mo)
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              data-testid="add-family-member-submit"
              style={{
                padding: '13px 16px',
                borderRadius: '14px',
                border: 'none',
                background: 'linear-gradient(135deg, #F2A93B, #E08E22)',
                color: '#0B1020',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              {submitting ? 'Saving...' : isHi ? 'सदस्य सेव करें' : 'Save member'}
            </button>
          </form>
        )}

        {/* COUPLE VIEW */}
        {mode === 'couple' && (
          <div style={{display: 'grid', gap: '14px'}} data-testid="couple-compatibility-view">
            {loadingCouple ? (
              <div style={cardStyle}>Calculating Ashtakoot /36 from both charts...</div>
            ) : coupleView ? (
              <>
                {/* Score Card */}
                <div
                  style={{
                    ...cardStyle,
                    background:
                      'linear-gradient(135deg, rgba(64, 34, 62, 0.92), rgba(19, 26, 46, 0.96))',
                    border: '1px solid rgba(242,169,59,0.4)',
                  }}
                >
                  <div style={{fontSize: '12px', color: '#F2A93B', fontWeight: 700}}>
                    {coupleView.userName} ({coupleView.userMoonSign}) × {coupleView.memberName} ({coupleView.partnerMoonSign})
                  </div>
                  <div style={{display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px'}}>
                    <span
                      style={{
                        fontFamily: 'var(--font-display, "Fraunces", serif)',
                        fontSize: '40px',
                        fontWeight: 700,
                        color: '#F2A93B',
                        lineHeight: 1,
                      }}
                    >
                      {coupleView.totalScore}
                    </span>
                    <span style={{fontSize: '15px', color: '#A7B0C6'}}>/ {coupleView.maxScore} Guna</span>
                  </div>
                  <p style={{margin: '8px 0 0', fontSize: '13.5px', color: '#F7F4EC', lineHeight: 1.5}}>
                    {coupleView.summaryLine}
                  </p>

                  <button
                    type="button"
                    data-testid="couple-ask-about-us-btn"
                    onClick={() => handleAskAboutUs(coupleView.memberId, coupleView.memberName)}
                    style={{
                      marginTop: '12px',
                      width: '100%',
                      padding: '12px 16px',
                      borderRadius: '14px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #F2A93B, #E08E22)',
                      color: '#0B1020',
                      fontWeight: 700,
                      fontSize: '14px',
                      cursor: 'pointer',
                    }}
                  >
                    ✦ {isHi ? 'हम दोनों के बारे में पूछें (Ask about us)' : 'Ask about us (reads both charts)'}
                  </button>
                </div>

                {/* 8 Koota Breakdown */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                    {isHi ? 'गुण मिलान — आसान भाषा में' : isHinglish ? 'Guna Milan — aasan bhasha mein' : 'Guna Milan — plain language'}
                  </div>
                  <div style={{display: 'grid', gap: '9px'}}>
                    {coupleView.kootas.map((k) => {
                      const pct = Math.round((k.score / Math.max(1, k.max)) * 100);
                      return (
                        <div key={k.key} style={{display: 'grid', gap: '3px'}}>
                          <div style={{display: 'flex', justifyContent: 'space-between', fontSize: '12.5px'}}>
                            <span style={{fontWeight: 700}}>{k.label}</span>
                            <span style={{color: '#F2A93B', fontWeight: 700}}>
                              {k.score} / {k.max}
                            </span>
                          </div>
                          <div style={{height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)'}}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                borderRadius: '999px',
                                background: pct >= 60 ? '#4FCB8A' : pct >= 35 ? '#F0B44C' : '#E5484D',
                              }}
                            />
                          </div>
                          <div style={{fontSize: '11.5px', color: '#A7B0C6'}}>{k.summary}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Strengths & Watch */}
                <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px'}}>
                  <div style={cardStyle}>
                    <div style={{fontSize: '11px', fontWeight: 700, color: '#4FCB8A', textTransform: 'uppercase', marginBottom: '6px'}}>
                      {isHi ? 'ताकत' : isHinglish ? 'Strengths' : 'Strengths'}
                    </div>
                    <ul style={{margin: 0, paddingLeft: '16px', fontSize: '12.5px', color: '#CFD6EA', display: 'grid', gap: '5px'}}>
                      {coupleView.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div style={cardStyle}>
                    <div style={{fontSize: '11px', fontWeight: 700, color: '#F0B44C', textTransform: 'uppercase', marginBottom: '6px'}}>
                      {isHi ? 'ध्यान रखें' : isHinglish ? 'Dhyan rakhein' : 'Watch points'}
                    </div>
                    <ul style={{margin: 0, paddingLeft: '16px', fontSize: '12.5px', color: '#CFD6EA', display: 'grid', gap: '5px'}}>
                      {coupleView.watchPoints.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Shared Windows */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                    {isHi ? 'साथ के अच्छे समय' : isHinglish ? 'Saath ke achhe windows' : 'Shared windows together'}
                  </div>
                  <div style={{display: 'grid', gap: '8px'}}>
                    {coupleView.shared2027Windows.map((w, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '12px',
                          background: 'rgba(11,16,32,0.72)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          display: 'grid',
                          gap: '4px',
                        }}
                      >
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                          <span style={{fontSize: '12.5px', fontWeight: 700}}>{w.monthRange}</span>
                          <span style={{fontSize: '11px', fontWeight: 700, color: STATUS_DOT[w.status]}}>
                            {w.statusLabel}
                          </span>
                        </div>
                        <div style={{fontSize: '12.5px', color: '#CFD6EA'}}>{w.note}</div>
                      </div>
                    ))}
                  </div>

                  {!coupleView.fullReportUnlocked && (
                    <button
                      type="button"
                      data-testid="couple-unlock-report-btn"
                      onClick={() => void handleUnlockCoupleReport()}
                      style={{
                        marginTop: '12px',
                        width: '100%',
                        minHeight: '46px',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        border: '1px solid #F2A93B',
                        background: 'rgba(242,169,59,0.16)',
                        color: '#F2A93B',
                        fontWeight: 700,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                      }}
                    >
                      {isHi
                        ? `पूरी कपल रिपोर्ट अनलॉक करें · ₹${coupleView.coupleReportPriceInr}`
                        : isHinglish
                          ? `Full Couple Report unlock karein · ₹${coupleView.coupleReportPriceInr}`
                          : `Unlock Full Couple Report · ₹${coupleView.coupleReportPriceInr} (or included in Family)`}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div style={cardStyle}>Could not load compatibility right now.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
