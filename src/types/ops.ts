export type CallWindowSlot = 'Morning' | 'Afternoon' | 'Evening';

export interface CallTimeWindow {
  date: string; // YYYY-MM-DD
  slot: CallWindowSlot;
}

export type CallLanguage = 'English' | 'Hindi' | 'Hinglish' | 'Marathi';

export type CallRequestStatus =
  | 'requested'
  | 'confirming'
  | 'scheduled'
  | 'completed'
  | 'cancelled';

export type CallListFilter =
  | 'needs_scheduling'
  | 'today'
  | 'upcoming'
  | 'requested'
  | 'confirming'
  | 'scheduled'
  | 'completed'
  | 'cancelled'
  | 'all';

export type CallPaymentStatus = 'paid' | 'entitlement' | 'unpaid';

export type CallBirthGender = 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';

export interface CallBirthDetails {
  name: string;
  dob: string; // YYYY-MM-DD
  tob: string; // HH:mm or '' when timeUnknown is true
  timeUnknown: boolean;
  pob: string;
  gender?: CallBirthGender;
}

export interface CallBookingDraft {
  windows: CallTimeWindow[];
  language: CallLanguage;
  question: string;
  topic?: string | null;
  birthDetails: CallBirthDetails;
  userName?: string;
  packId?: string | null;
}

export interface CallUnpaidOverrideRecord {
  actorUid: string;
  actorEmail: string;
  reason: string;
  overriddenAt: string;
}

export interface CallBookingEligibilityResponse {
  available: boolean;
  productId: 'session_astrologer';
  priceInr: number | null;
  durationMinutes: number;
  hasUnusedEntitlement: boolean;
  entitlementProduct: string | null;
  unlinkedPaidPurchaseId: string | null;
}

export interface CallRequestRecord {
  id: string;
  uid: string;
  packId: string | null;
  userName: string;
  userPhone: string;
  birthDetails?: CallBirthDetails | null;
  topic?: string | null;
  windows: CallTimeWindow[];
  language: CallLanguage;
  question: string;
  status: CallRequestStatus;
  scheduledAt: string | null; // ISO-8601 UTC timestamp
  meetLink: string | null;
  guideName: string | null;
  nextStep: string | null;
  cancelReason: string | null;
  whatsappHandoffShown?: boolean;
  paymentStatus?: CallPaymentStatus;
  paymentOrderId?: string | null;
  paymentId?: string | null;
  purchaseId?: string | null;
  paymentAmountInr?: number | null;
  paymentProductKey?: string | null;
  entitlementId?: string | null;
  unpaidOverride?: CallUnpaidOverrideRecord | null;
  createdAt: string;
  updatedAt: string;
}

export type WaTriggerKey =
  | 'plan_released'
  | 'call_scheduled'
  | 'call_reminder'
  | 'next_step_saved'
  | 'checkin_day_7'
  | 'checkin_day_30';

export type WaQueueStatus = 'pending' | 'sent' | 'skipped';

export interface WaQueueItem {
  id: string;
  dedupeKey: string;
  trigger: WaTriggerKey;
  uid: string;
  refId: string;
  recipientName: string;
  recipientPhone: string;
  normalizedPhone: string;
  messageText: string;
  waMeUrl: string;
  status: WaQueueStatus;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  sentBy: string | null;
  skippedAt: string | null;
  skippedBy: string | null;
}

export interface FcmTokenRecord {
  id: string;
  uid: string;
  token: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}

export interface PushConfigResponse {
  enabled: boolean;
  vapidKey: string | null;
}
