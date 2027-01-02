import React, {useState} from 'react';
import {AlertTriangle, CheckCircle2, RefreshCw, Search, Trash2, X} from 'lucide-react';
import {consoleDataApi} from '../../lib/consoleDataApi';
import type {
  ConsolePrivacyEraseResponse,
  ConsolePrivacyLookupResponse,
} from '../../types/consoleData';

interface EraseUserByPhoneModalProps {
  idToken: string;
  onClose: () => void;
  onErased?: () => void;
}

const STRICT_E164_RE = /^\+[1-9]\d{7,14}$/;

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(ts));
}

export const EraseUserByPhoneModal: React.FC<EraseUserByPhoneModalProps> = ({
  idToken,
  onClose,
  onErased,
}) => {
  const [phoneInput, setPhoneInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [preview, setPreview] = useState<ConsolePrivacyLookupResponse | null>(null);
  const [confirmPhone, setConfirmPhone] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [erasing, setErasing] = useState(false);
  const [result, setResult] = useState<ConsolePrivacyEraseResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phoneInput.trim();
    if (!STRICT_E164_RE.test(cleaned)) {
      setErrorMsg('Enter a phone number in E.164 format, for example +919876543210.');
      return;
    }
    setErrorMsg(null);
    setResult(null);
    setConfirmPhone('');
    setConfirmText('');
    setLookupLoading(true);
    try {
      const data = await consoleDataApi.lookupPrivacyUser(idToken, cleaned);
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to look up user by phone.');
    } finally {
      setLookupLoading(false);
    }
  };

  const runErase = async () => {
    if (!preview) return;
    setErrorMsg(null);
    setErasing(true);
    try {
      const res = await consoleDataApi.erasePrivacyUser(idToken, {
        phone: preview.phone,
        confirmPhone: confirmPhone.trim(),
        confirmText: confirmText.trim(),
      });
      setResult(res);
      if (onErased) {
        onErased();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'User erasure failed.');
    } finally {
      setErasing(false);
    }
  };

  const canConfirmErase =
    Boolean(preview) &&
    !erasing &&
    confirmPhone.trim() === preview?.phone &&
    confirmText.trim() === 'ERASE';

  const totalBillingRecords = preview
    ? preview.counts.orders +
      preview.counts.purchases +
      preview.counts.subscriptions +
      preview.counts.refundRequests
    : 0;

  return (
    <div
      data-testid="erase-user-modal"
      className="dv-console-dark [position:fixed] inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#E5484D]/35 bg-[#161942] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wider font-semibold text-[#F9B4B6]">
              <Trash2 className="w-3.5 h-3.5 text-[#E5484D]" />
              Owner privacy action
            </div>
            <h2 className="font-serif text-xl text-[#FBF5E6] mt-1">Erase user data by phone</h2>
            <p className="text-xs text-[#868AB4] mt-0.5">
              Permanently erases profile, asks, reports, family, credits, caches and Firebase Auth.
              Payment, order and refund records are anonymised for tax and accounting.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-white/10 text-[#B9BBDD] hover:text-[#FBF5E6] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step 1: Lookup by E.164 phone */}
        <form onSubmit={handleLookup} className="space-y-2">
          <label
            htmlFor="erase-phone-input"
            className="block text-xs font-medium text-[#D6D8F2]"
          >
            Customer phone number (E.164 format)
          </label>
          <div className="flex gap-2">
            <input
              id="erase-phone-input"
              data-testid="erase-phone-input"
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+919876543210"
              className="flex-1 px-3 py-2 rounded-lg border border-white/15 bg-[#0E1030] text-sm font-mono text-[#FBF5E6] placeholder-[#A6ABD4] focus:outline-none focus:border-[#F2A93B]/60"
            />
            <button
              type="submit"
              data-testid="erase-lookup-btn"
              disabled={lookupLoading || !phoneInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F2A93B] text-[#0E1030] text-xs font-semibold hover:bg-[#F7BD62] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              {lookupLoading ? 'Looking up…' : 'Look up'}
            </button>
          </div>
        </form>

        {errorMsg && (
          <div
            data-testid="erase-error-banner"
            className="rounded-lg border border-[#E5484D]/45 bg-[#E5484D]/12 px-3.5 py-2.5 text-xs text-[#F9B4B6]"
          >
            {errorMsg}
          </div>
        )}

        {/* Step 2: Preview & Confirmation */}
        {preview && !result && (
          <div data-testid="erase-preview-panel" className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#0E1030]/75 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                  Account preview
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    preview.found
                      ? 'bg-[#F2A93B]/15 text-[#F7B84F] border border-[#F2A93B]/35'
                      : 'bg-white/10 text-[#B9BBDD]'
                  }`}
                >
                  {preview.found ? 'Records found' : 'No user doc or Auth account found'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <div className="text-[#868AB4]">UID</div>
                  <div className="font-mono text-[#FBF5E6] break-all mt-0.5">
                    {preview.primaryUid ?? '—'}
                  </div>
                  {preview.matchedUids.length > 1 && (
                    <div className="text-[11px] text-[#868AB4] mt-0.5">
                      +{preview.matchedUids.length - 1} linked UID(s):{' '}
                      {preview.matchedUids
                        .filter((u) => u !== preview.primaryUid)
                        .join(', ')}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[#868AB4]">Name</div>
                  <div className="text-[#FBF5E6] mt-0.5">{preview.name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[#868AB4]">Created</div>
                  <div className="text-[#D6D8F2] tabular-nums mt-0.5">
                    {formatDate(preview.createdAt)}
                  </div>
                </div>
                <div>
                  <div className="text-[#868AB4]">Firebase Auth</div>
                  <div className="text-[#D6D8F2] mt-0.5">
                    {preview.authUser
                      ? `Found (${preview.authUser.uid})`
                      : 'No Auth user for this phone'}
                  </div>
                </div>
              </div>

              {preview.authLookupWarning && (
                <div className="rounded-lg border border-[#F2A93B]/35 bg-[#F2A93B]/10 px-3 py-2 text-[11px] text-[#F7B84F]">
                  Auth lookup note: {preview.authLookupWarning}
                </div>
              )}

              <div className="pt-2 border-t border-white/10">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#868AB4] mb-2">
                  Data counts
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Asks</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.asks}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Reports</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.reports}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Family members</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.familyMembers}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Packs / Credits</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.packs} /{' '}
                      {preview.counts.questionCredits + preview.counts.subscriptionCredits}
                    </div>
                    <div className="text-[10.5px] text-[#868AB4]">
                      Plan: {preview.counts.activeSubscription}
                      {preview.counts.hasFreePhoneAllowance ? ' · free used' : ''}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#F2A93B]/25 bg-[#161942] p-2.5">
                    <div className="text-[#F7B84F]">Orders & payments</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {totalBillingRecords}
                    </div>
                    <div className="text-[10.5px] text-[#868AB4]">
                      Anonymised, not deleted
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Call requests</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.callRequests}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Daily data</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.dailyData}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#161942] p-2.5">
                    <div className="text-[#868AB4]">Refunds</div>
                    <div className="font-mono text-base text-[#FBF5E6] tabular-nums">
                      {preview.counts.refundRequests}
                    </div>
                    <div className="text-[10.5px] text-[#868AB4]">Anonymised</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Double confirmation */}
            <div className="rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/8 p-4 space-y-3">
              <div className="flex items-start gap-2 text-xs text-[#F9B4B6]">
                <AlertTriangle className="w-4 h-4 text-[#E5484D] shrink-0 mt-0.5" />
                <span>
                  This cannot be undone. Type <strong className="font-mono">{preview.phone}</strong>{' '}
                  again and the word <strong className="font-mono">ERASE</strong> to proceed.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="erase-confirm-phone"
                    className="block text-[11px] text-[#D6D8F2] mb-1"
                  >
                    Re-enter phone ({preview.phone})
                  </label>
                  <input
                    id="erase-confirm-phone"
                    data-testid="erase-confirm-phone"
                    type="tel"
                    value={confirmPhone}
                    onChange={(e) => setConfirmPhone(e.target.value)}
                    placeholder={preview.phone}
                    className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#0E1030] text-xs font-mono text-[#FBF5E6] focus:outline-none focus:border-[#E5484D]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="erase-confirm-word"
                    className="block text-[11px] text-[#D6D8F2] mb-1"
                  >
                    Type ERASE to confirm
                  </label>
                  <input
                    id="erase-confirm-word"
                    data-testid="erase-confirm-word"
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="ERASE"
                    className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#0E1030] text-xs font-mono text-[#FBF5E6] focus:outline-none focus:border-[#E5484D]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-white/15 text-xs text-[#B9BBDD] hover:text-[#FBF5E6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="erase-confirm-submit-btn"
                  disabled={!canConfirmErase}
                  onClick={() => void runErase()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E5484D] text-white text-xs font-semibold hover:bg-[#EE5D61] disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {erasing ? 'Erasing…' : 'Erase user data permanently'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Result summary + partial failure retry */}
        {result && (
          <div data-testid="erase-result-panel" className="space-y-3">
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                result.status === 'partial_failure'
                  ? 'border-[#F2A93B]/45 bg-[#F2A93B]/10'
                  : 'border-[#4FCB8A]/40 bg-[#4FCB8A]/10'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FBF5E6]">
                {result.status === 'partial_failure' ? (
                  <AlertTriangle className="w-4 h-4 text-[#F2A93B]" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#4FCB8A]" />
                )}
                {result.status === 'partial_failure'
                  ? 'Erasure completed with partial failures'
                  : result.status === 'not_found'
                    ? 'No active user records remained (counters cleared & logged)'
                    : 'User data erased and billing records anonymised'}
              </div>
              <div className="text-xs text-[#D6D8F2] space-y-1">
                <div>
                  Audit log ID:{' '}
                  <span className="font-mono text-[#FBF5E6]">{result.auditLogId}</span>
                </div>
                <div>
                  Anonymised billing UID:{' '}
                  <span className="font-mono text-[#FBF5E6]">{result.erasedUid}</span>
                </div>
                <div>
                  Firebase Auth users deleted:{' '}
                  <span className="font-mono">{result.authDeletedCount}</span> · Per-phone counters
                  cleared: <span className="font-mono">{result.phoneCountersCleared ? 'yes' : 'no'}</span>
                </div>
              </div>
            </div>

            {result.failedSteps.length > 0 && (
              <div
                data-testid="erase-failed-steps"
                className="rounded-xl border border-[#E5484D]/45 bg-[#E5484D]/10 p-3.5 space-y-2"
              >
                <div className="text-xs font-semibold text-[#F9B4B6]">
                  Failed collections / steps ({result.failedSteps.length})
                </div>
                <ul className="space-y-1 text-xs text-[#F9B4B6]">
                  {result.failedSteps.map((f, idx) => (
                    <li key={`${f.step}-${idx}`} className="font-mono">
                      {f.step}: {f.error}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  data-testid="erase-retry-btn"
                  disabled={erasing}
                  onClick={() => void runErase()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F2A93B] text-[#0E1030] text-xs font-semibold hover:bg-[#F7BD62] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${erasing ? 'animate-spin' : ''}`} />
                  {erasing ? 'Retrying…' : 'Re-run erasure (idempotent)'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#868AB4] mb-1.5">
                  Anonymised (kept for accounting)
                </div>
                <div className="space-y-1 font-mono text-[#D6D8F2]">
                  {Object.entries(result.anonymisedCounts).map(([col, n]) => (
                    <div key={col} className="flex justify-between">
                      <span>{col}</span>
                      <span>{n}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#868AB4] mb-1.5">
                  Erased collections ({result.collectionsAffected.length} touched)
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[#D6D8F2]">
                  {Object.entries(result.erasedCounts)
                    .filter(([, n]) => n > 0)
                    .map(([col, n]) => (
                      <div key={col} className="flex justify-between">
                        <span>{col}</span>
                        <span>{n}</span>
                      </div>
                    ))}
                  {Object.values(result.erasedCounts).every((n) => n === 0) && (
                    <div className="text-[#868AB4]">0 documents deleted</div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-white/15 bg-[#1C2052] text-xs font-medium text-[#FBF5E6] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
