import React, {useCallback, useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {
  formatBirthDateReadable,
  formatBirthTimeReadable,
  formatCallDetailsForCopy,
  formatGenderReadable,
} from '../../lib/callWhatsAppHandoff';
import {consoleAuth} from '../../lib/firebase';
import {formatIstDateTime, isSafeHttpsUrl} from '../../lib/ics';
import type {CallListFilter, CallPaymentStatus, CallRequestRecord} from '../../types/ops';
import {ConsoleAuthGate, useConsoleAuth} from '../console/ConsoleAuthGate';

void consoleAuth;

const FILTER_TABS: {key: CallListFilter; label: string}[] = [
  {key: 'needs_scheduling', label: 'Needs scheduling'},
  {key: 'today', label: 'Today'},
  {key: 'upcoming', label: 'Upcoming'},
  {key: 'completed', label: 'Completed'},
  {key: 'cancelled', label: 'Cancelled'},
  {key: 'all', label: 'All'},
];

function defaultIstDatetimeLocal(): string {
  const dt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/**
 * Converts a datetime-local value interpreted in IST (Asia/Kolkata, UTC+05:30)
 * into an ISO-8601 UTC timestamp string.
 */
function istLocalToUtcIso(istDatetimeLocal: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(istDatetimeLocal)) return null;
  const parsed = new Date(`${istDatetimeLocal}:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function statusBadgeStyle(status: CallRequestRecord['status']): string {
  switch (status) {
    case 'scheduled':
      return 'bg-[#ECEEF5] text-[#151D45]';
    case 'completed':
      return 'bg-[#E6EFFC] text-[#1D4E89]';
    case 'cancelled':
      return 'bg-[#FDF0EE] text-[#9A2E20]';
    case 'confirming':
      return 'bg-[#FFF5DF] text-[#946200]';
    default:
      return 'bg-[#F5F2EA] text-[#1C1F4D]';
  }
}

function getCallPaymentStatus(c: CallRequestRecord): CallPaymentStatus {
  if (
    c.paymentStatus === 'paid' ||
    c.paymentStatus === 'entitlement' ||
    c.paymentStatus === 'unpaid'
  ) {
    return c.paymentStatus;
  }
  if (c.paymentId || c.paymentOrderId || c.purchaseId) return 'paid';
  if (c.entitlementId) return 'entitlement';
  return 'unpaid';
}

function paymentBadgeStyle(paymentStatus: CallPaymentStatus): string {
  switch (paymentStatus) {
    case 'paid':
      return 'bg-[#E7F6EC] text-[#146C3B] border border-[#B7E4C7]';
    case 'entitlement':
      return 'bg-[#E9ECF8] text-[#1C2E7A] border border-[#C6D0F5]';
    default:
      return 'bg-[#FDF0EE] text-[#9A2E20] border border-[#F3C5BD]';
  }
}

export const ConsoleCallsPage: React.FC = () => {
  const authState = useConsoleAuth();
  const {authReady, canAccess, isDev, getIdToken, recheckRole} = authState;

  const [filter, setFilter] = useState<CallListFilter>('needs_scheduling');
  const [calls, setCalls] = useState<CallRequestRecord[]>([]);
  const [serverIsOwner, setServerIsOwner] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elevating, setElevating] = useState(false);
  const [copiedCallId, setCopiedCallId] = useState<string | null>(null);

  // Inline action drawers keyed by callId
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [schedulingOverrideMode, setSchedulingOverrideMode] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [istDateTime, setIstDateTime] = useState<string>(() => defaultIstDatetimeLocal());
  const [meetLink, setMeetLink] = useState('https://meet.google.com/');
  const [guideName, setGuideName] = useState('Divyantar Astrologer');

  const [completingId, setCompletingId] = useState<string | null>(null);
  const [nextStepText, setNextStepText] = useState('');

  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const isOwner = serverIsOwner || authState.consoleRole === 'owner';

  const loadCalls = useCallback(
    async (activeFilter: CallListFilter) => {
      if (!canAccess) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const idToken = await getIdToken();
        const res = await api.consoleListCalls(activeFilter, idToken);
        setCalls(res.calls);
        setServerIsOwner(Boolean(res.isOwner));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load call requests.');
      } finally {
        setLoading(false);
      }
    },
    [canAccess, getIdToken]
  );

  useEffect(() => {
    if (authReady && canAccess) {
      void loadCalls(filter);
    }
  }, [authReady, canAccess, filter, loadCalls]);

  const handleGrantDevAdmin = async () => {
    const idToken = await getIdToken();
    if (!idToken) {
      setErrorMsg('Sign in with your test phone number first, then click here.');
      return;
    }
    setElevating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.devGrantAdmin(idToken);
      await getIdToken(true);
      await recheckRole();
      setStatusMsg(
        res.customClaimsUpdated
          ? `Granted admin custom claims to ${res.uid}.`
          : `Dev admin active for ${res.uid} in this preview session.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to grant dev admin.');
    } finally {
      setElevating(false);
    }
  };

  const handleMarkConfirming = async (callId: string) => {
    setBusyId(callId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const idToken = await getIdToken();
      await api.consoleMarkCallConfirming(callId, idToken);
      setStatusMsg('Call marked as confirming.');
      await loadCalls(filter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update call status.');
    } finally {
      setBusyId(null);
    }
  };

  const openScheduleDrawer = (call: CallRequestRecord, useOwnerOverride = false) => {
    setSchedulingId(call.id);
    setSchedulingOverrideMode(useOwnerOverride);
    setOverrideReason('');
    setCompletingId(null);
    setCancellingId(null);
    setIstDateTime(defaultIstDatetimeLocal());
    setMeetLink(call.meetLink || 'https://meet.google.com/');
    setGuideName(call.guideName || 'Divyantar Astrologer');
  };

  const handleScheduleSubmit = async (callId: string) => {
    const utcIso = istLocalToUtcIso(istDateTime);
    if (!utcIso) {
      setErrorMsg('Pick a valid date and time in IST.');
      return;
    }
    if (!isSafeHttpsUrl(meetLink)) {
      setErrorMsg('Meet link must be a valid https:// URL.');
      return;
    }
    if (!guideName.trim()) {
      setErrorMsg('Please enter the astrologer name.');
      return;
    }
    if (schedulingOverrideMode && overrideReason.trim().length < 5) {
      setErrorMsg('Enter a clear override reason (at least 5 characters) for the audit log.');
      return;
    }

    setBusyId(callId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const idToken = await getIdToken();
      await api.consoleScheduleCall(
        callId,
        {
          scheduledAt: utcIso,
          meetLink: meetLink.trim(),
          guideName: guideName.trim(),
          ...(schedulingOverrideMode
            ? {ownerOverride: true, overrideReason: overrideReason.trim()}
            : {}),
        },
        idToken
      );
      setSchedulingId(null);
      setSchedulingOverrideMode(false);
      setOverrideReason('');
      setStatusMsg(
        schedulingOverrideMode
          ? 'Unpaid call scheduled via owner override (audit log recorded) and push notification sent.'
          : 'Call scheduled and push notification sent to member.'
      );
      await loadCalls(filter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to schedule call.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteSubmit = async (callId: string) => {
    if (!nextStepText.trim()) {
      setErrorMsg('Please enter the astrologer next step before completing.');
      return;
    }
    setBusyId(callId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const idToken = await getIdToken();
      await api.consoleCompleteCall(callId, nextStepText.trim(), idToken);
      setCompletingId(null);
      setNextStepText('');
      setStatusMsg('Call marked completed and next step shared via Push + Guide tab.');
      await loadCalls(filter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete call.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSubmit = async (callId: string) => {
    setBusyId(callId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const idToken = await getIdToken();
      await api.consoleCancelCall(callId, cancelReason.trim() || undefined, idToken);
      setCancellingId(null);
      setCancelReason('');
      setStatusMsg('Call request cancelled.');
      await loadCalls(filter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel call.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyDetails = async (call: CallRequestRecord) => {
    const text = formatCallDetailsForCopy(call);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedCallId(call.id);
      setStatusMsg(`Copied booking ${call.id} details to clipboard.`);
      window.setTimeout(() => {
        setCopiedCallId((prev) => (prev === call.id ? null : prev));
      }, 2500);
    } catch {
      setErrorMsg('Unable to copy details automatically. Please copy manually.');
    }
  };

  if (!authReady || !canAccess) {
    return (
      <ConsoleAuthGate
        authState={authState}
        loadingLabel="Loading Calls Console…"
        noAccessDetail="This console requires an astrologer, guide, admin, or owner role."
      >
        {null}
      </ConsoleAuthGate>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBF7F0] text-[#1C1F4D]">
      <header className="sticky top-0 z-20 bg-[#1C1F4D] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-[#F2A93B] font-semibold">
            Divyantar · Ops Console
          </div>
          <h1 className="text-lg font-semibold text-white">Astrologer Call Requests</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isDev && (
            <button
              type="button"
              disabled={elevating}
              onClick={handleGrantDevAdmin}
              className="px-3 py-1.5 rounded-lg bg-[#F2A93B] text-[#1C1F4D] font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {elevating ? 'Granting…' : 'Make test user Admin (dev)'}
            </button>
          )}
          <a href="/console/review" className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white">
            Pack Review
          </a>
          <a href="/admin/content" className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white">
            Content Admin
          </a>
          <a href="/" className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white">
            App Home
          </a>
        </div>
      </header>

      <div className="max-w-6xl mx-auto p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex flex-wrap gap-2">
            {FILTER_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                className={`px-3.5 py-2 rounded-xl text-sm font-medium border transition ${
                  filter === t.key
                    ? 'bg-[#1C1F4D] text-white border-[#1C1F4D]'
                    : 'bg-white text-[#1C1F4D] border-[#E5DEC9] hover:border-[#1C1F4D]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadCalls(filter)}
            className="px-3.5 py-2 rounded-xl text-sm font-medium bg-white text-[#1C1F4D] border border-[#E5DEC9] hover:border-[#1C1F4D]"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {statusMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-[#ECEEF5] border border-[#BFE2CB] text-[#151D45] text-sm">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-[#FDF0EE] border border-[#F3C5BD] text-[#9A2E20] text-sm">
            {errorMsg}
          </div>
        )}

        {calls.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#EAE4D7] p-8 text-center text-sm text-[#53556F]">
            No call requests in <b>{FILTER_TABS.find((t) => t.key === filter)?.label ?? filter}</b>{' '}
            right now.
          </div>
        ) : (
          <div className="space-y-4">
            {calls.map((c) => {
              const isBusy = busyId === c.id;
              const paymentStatus = getCallPaymentStatus(c);
              const isUnpaid = paymentStatus === 'unpaid';
              return (
                <section
                  key={c.id}
                  data-testid={`console-call-card-${c.id}`}
                  className="bg-white rounded-2xl border border-[#EAE4D7] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-[#1C1F4D]">
                          {c.userName || 'Divyantar user'}
                        </h2>
                        <span className="text-xs font-mono text-[#53556F]">
                          {c.userPhone || 'No phone on file'}
                        </span>
                        <span
                          className={`text-xs px-2.5 py-0.5 rounded-md font-semibold ${statusBadgeStyle(
                            c.status
                          )}`}
                        >
                          {c.status}
                        </span>
                        <span
                          data-testid={`call-payment-badge-${c.id}`}
                          className={`text-xs px-2.5 py-0.5 rounded-md font-semibold ${paymentBadgeStyle(
                            paymentStatus
                          )}`}
                        >
                          {paymentStatus === 'paid'
                            ? `Paid${typeof c.paymentAmountInr === 'number' ? ` · ₹${c.paymentAmountInr.toLocaleString('en-IN')}` : ''}`
                            : paymentStatus === 'entitlement'
                              ? 'Entitlement'
                              : 'Unpaid'}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-md bg-[#F5F2EA] text-[#1C1F4D]">
                          {c.language}
                        </span>
                      </div>
                      <div className="text-xs text-[#53556F] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>
                          Request <code>{c.id}</code> · Created {formatIstDateTime(c.createdAt)}
                        </span>
                        {paymentStatus === 'paid' && c.paymentOrderId && (
                          <span className="font-mono text-[#146C3B]">
                            · Order {c.paymentOrderId}
                          </span>
                        )}
                        {paymentStatus === 'entitlement' && c.entitlementId && (
                          <span className="font-mono text-[#1C2E7A]">
                            · Pack {c.entitlementId}
                          </span>
                        )}
                        {c.packId && (
                          <a
                            href={`/console/review?packId=${encodeURIComponent(c.packId)}`}
                            className="text-[#1C1F4D] font-semibold underline hover:opacity-75"
                          >
                            · View Clarity Pack ({c.packId.slice(0, 12)})
                          </a>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid={`call-copy-details-${c.id}`}
                      onClick={() => void handleCopyDetails(c)}
                      className="px-3 py-1.5 rounded-xl border border-[#DFD8C8] bg-[#FBF7F0] text-[#1C1F4D] text-xs font-semibold hover:border-[#1C1F4D] shrink-0"
                    >
                      {copiedCallId === c.id ? 'Copied' : 'Copy details'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                    <div
                      data-testid={`call-birth-details-${c.id}`}
                      className="p-3 rounded-xl bg-[#FBF7F0] border border-[#EFE9DB]"
                    >
                      <div className="text-xs font-semibold uppercase text-[#53556F]">
                        Birth details
                      </div>
                      {c.birthDetails ? (
                        <dl className="mt-1.5 space-y-1 text-xs text-[#1C1F4D]">
                          <div>
                            <dt className="inline font-semibold text-[#53556F]">Name: </dt>
                            <dd className="inline">{c.birthDetails.name}</dd>
                          </div>
                          <div>
                            <dt className="inline font-semibold text-[#53556F]">DOB: </dt>
                            <dd className="inline">
                              {formatBirthDateReadable(c.birthDetails.dob, 'en')}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline font-semibold text-[#53556F]">TOB: </dt>
                            <dd className="inline">
                              {formatBirthTimeReadable(c.birthDetails, 'en')}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline font-semibold text-[#53556F]">Place: </dt>
                            <dd className="inline">{c.birthDetails.pob}</dd>
                          </div>
                          {c.birthDetails.gender && (
                            <div>
                              <dt className="inline font-semibold text-[#53556F]">Gender: </dt>
                              <dd className="inline">
                                {formatGenderReadable(c.birthDetails.gender, 'en')}
                              </dd>
                            </div>
                          )}
                        </dl>
                      ) : (
                        <p className="mt-1 text-xs text-[#53556F]">
                          Not captured on this legacy booking.
                        </p>
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-[#FBF7F0] border border-[#EFE9DB]">
                      <div className="text-xs font-semibold uppercase text-[#53556F]">
                        Preferred windows
                      </div>
                      <ul className="mt-1 space-y-0.5 text-sm text-[#1C1F4D]">
                        {c.windows.map((w, idx) => (
                          <li key={`${w.date}-${w.slot}-${idx}`}>
                            {w.date} · <b>{w.slot}</b>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 rounded-xl bg-[#FBF7F0] border border-[#EFE9DB]">
                      <div className="text-xs font-semibold uppercase text-[#53556F]">
                        User’s question
                      </div>
                      {c.topic && (
                        <div className="mt-1 text-xs font-semibold text-[#53556F]">
                          Topic: {c.topic}
                        </div>
                      )}
                      <p className="mt-1 text-sm text-[#1C1F4D]">{c.question}</p>
                    </div>
                  </div>

                  {c.scheduledAt && (
                    <div className="p-3 rounded-xl bg-[#ECEEF5] border border-[#BFE2CB] text-sm text-[#151D45] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <b>Scheduled:</b> {formatIstDateTime(c.scheduledAt)} · Astrologer:{' '}
                        <b>{c.guideName || 'Astrologer'}</b>
                      </div>
                      {c.meetLink && isSafeHttpsUrl(c.meetLink) && (
                        <a
                          href={c.meetLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold underline text-[#151D45]"
                        >
                          Open Meet link
                        </a>
                      )}
                    </div>
                  )}

                  {c.unpaidOverride && (
                    <div
                      data-testid={`call-override-note-${c.id}`}
                      className="p-3 rounded-xl bg-[#FFF5DF] border border-[#EBD29B] text-xs text-[#6B4700]"
                    >
                      <b>Scheduled via owner override</b> by{' '}
                      {c.unpaidOverride.actorEmail || c.unpaidOverride.actorUid} on{' '}
                      {formatIstDateTime(c.unpaidOverride.overriddenAt)} · Reason:{' '}
                      {c.unpaidOverride.reason}
                    </div>
                  )}

                  {c.nextStep && (
                    <div className="p-3 rounded-xl bg-[#E6EFFC] border border-[#C5D8F6] text-sm text-[#1D4E89]">
                      <b>Saved next step:</b> {c.nextStep}
                    </div>
                  )}

                  {c.cancelReason && (
                    <div className="p-3 rounded-xl bg-[#FDF0EE] border border-[#F3C5BD] text-xs text-[#9A2E20]">
                      <b>Cancel note:</b> {c.cancelReason}
                    </div>
                  )}

                  {/* Action Buttons */}
                  {c.status !== 'completed' && c.status !== 'cancelled' && (
                    <div className="pt-2 border-t border-[#EFE9DB] flex flex-wrap items-center gap-2">
                      {c.status === 'requested' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleMarkConfirming(c.id)}
                          className="px-3.5 py-2 rounded-xl border border-[#1C1F4D] text-[#1C1F4D] text-xs font-semibold hover:bg-[#F5F2EA] disabled:opacity-50"
                        >
                          Mark confirming
                        </button>
                      )}

                      {(c.status === 'requested' || c.status === 'confirming') && (
                        <>
                          <button
                            type="button"
                            data-testid={`call-schedule-btn-${c.id}`}
                            disabled={isBusy || isUnpaid}
                            title={
                              isUnpaid
                                ? 'Payment required before scheduling this call'
                                : 'Schedule this call'
                            }
                            onClick={() => openScheduleDrawer(c, false)}
                            className="px-4 py-2 rounded-xl bg-[#151D45] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            Schedule call
                          </button>

                          {isUnpaid && (
                            <span className="text-xs text-[#9A2E20] font-medium">
                              Payment required before scheduling
                            </span>
                          )}

                          {isUnpaid && isOwner && (
                            <button
                              type="button"
                              data-testid={`call-owner-override-btn-${c.id}`}
                              disabled={isBusy}
                              onClick={() => openScheduleDrawer(c, true)}
                              className="px-3.5 py-2 rounded-xl bg-[#FFF5DF] border border-[#D49B2A] text-[#6B4700] text-xs font-semibold hover:bg-[#FDEBC2] disabled:opacity-50"
                            >
                              Owner override: schedule unpaid
                            </button>
                          )}
                        </>
                      )}

                      {c.status === 'scheduled' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setCompletingId(c.id);
                            setSchedulingId(null);
                            setCancellingId(null);
                            setNextStepText(c.nextStep || '');
                          }}
                          className="px-4 py-2 rounded-xl bg-[#1C1F4D] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          Mark completed
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setCancellingId(c.id);
                          setSchedulingId(null);
                          setCompletingId(null);
                          setCancelReason('');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#FDF0EE] border border-[#F3C5BD] text-[#9A2E20] text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {/* Inline Schedule Form */}
                  {schedulingId === c.id && (
                    <div
                      data-testid={`call-schedule-drawer-${c.id}`}
                      className={`p-4 rounded-xl border space-y-3 ${
                        schedulingOverrideMode
                          ? 'bg-[#FFFBF2] border-[#D49B2A]'
                          : 'bg-[#FBF7F0] border-[#DFD8C8]'
                      }`}
                    >
                      <div className="text-xs font-semibold uppercase text-[#53556F]">
                        {schedulingOverrideMode
                          ? 'Owner override: schedule unpaid call (IST · audited)'
                          : 'Confirm schedule (IST · Asia/Kolkata)'}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#3D405B] mb-1">
                            Date &amp; time (IST)
                          </label>
                          <input
                            type="datetime-local"
                            value={istDateTime}
                            onChange={(e) => setIstDateTime(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#3D405B] mb-1">
                            Google Meet / call link (https://)
                          </label>
                          <input
                            type="url"
                            value={meetLink}
                            onChange={(e) => setMeetLink(e.target.value)}
                            placeholder="https://meet.google.com/abc-defg-hij"
                            className="w-full px-3 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] placeholder:text-[#6B6E87] text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#3D405B] mb-1">
                            Astrologer name
                          </label>
                          <input
                            type="text"
                            value={guideName}
                            onChange={(e) => setGuideName(e.target.value)}
                            placeholder="Divyantar Astrologer"
                            className="w-full px-3 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] placeholder:text-[#6B6E87] text-sm"
                          />
                        </div>
                      </div>

                      {schedulingOverrideMode && (
                        <div>
                          <label
                            htmlFor={`override-reason-${c.id}`}
                            className="block text-xs font-semibold text-[#6B4700] mb-1"
                          >
                            Override reason (required · saved to adminAudit log)
                          </label>
                          <input
                            id={`override-reason-${c.id}`}
                            data-testid={`call-override-reason-input-${c.id}`}
                            type="text"
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="e.g. Complimentary reschedule approved by owner or offline UPI receipt verified"
                            className="w-full px-3 py-2 rounded-xl border border-[#D49B2A] bg-white text-[#1C1F4D] placeholder:text-[#6B6E87] text-sm"
                          />
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          data-testid={`call-schedule-confirm-btn-${c.id}`}
                          disabled={isBusy}
                          onClick={() => void handleScheduleSubmit(c.id)}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50 ${
                            schedulingOverrideMode
                              ? 'bg-[#8F5B00] text-white'
                              : 'bg-[#151D45] text-white'
                          }`}
                        >
                          {isBusy
                            ? 'Saving…'
                            : schedulingOverrideMode
                              ? 'Override & schedule call'
                              : 'Confirm & notify via Push'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSchedulingId(null);
                            setSchedulingOverrideMode(false);
                            setOverrideReason('');
                          }}
                          className="px-3.5 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] text-xs font-medium"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Complete Form */}
                  {completingId === c.id && (
                    <div className="p-4 rounded-xl bg-[#FBF7F0] border border-[#DFD8C8] space-y-3">
                      <div className="text-xs font-semibold uppercase text-[#53556F]">
                        Save astrologer’s next step (shown in user’s Guide tab &amp; Push notification)
                      </div>
                      <textarea
                        rows={3}
                        value={nextStepText}
                        onChange={(e) => setNextStepText(e.target.value)}
                        placeholder="Write one practical next step for the next 7 days…"
                        className="w-full px-3 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] placeholder:text-[#6B6E87] text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCompleteSubmit(c.id)}
                          className="px-4 py-2 rounded-xl bg-[#1C1F4D] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {isBusy ? 'Saving…' : 'Complete call & send Push'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompletingId(null)}
                          className="px-3.5 py-2 rounded-xl border border-[#DFD8C8] bg-white text-[#1C1F4D] text-xs font-medium"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Cancel Form */}
                  {cancellingId === c.id && (
                    <div className="p-4 rounded-xl bg-[#FDF0EE] border border-[#F3C5BD] space-y-3">
                      <div className="text-xs font-semibold uppercase text-[#9A2E20]">
                        Cancel this call request
                      </div>
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Optional reason shown to user…"
                        className="w-full px-3 py-2 rounded-xl border border-[#F3C5BD] bg-white text-[#1C1F4D] placeholder:text-[#6B6E87] text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCancelSubmit(c.id)}
                          className="px-4 py-2 rounded-xl bg-[#9A2E20] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {isBusy ? 'Cancelling…' : 'Confirm cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancellingId(null)}
                          className="px-3.5 py-2 rounded-xl border border-[#F3C5BD] bg-white text-[#1C1F4D] text-xs font-medium"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
