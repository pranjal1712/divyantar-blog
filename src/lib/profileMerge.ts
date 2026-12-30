import type {FirestoreUserProfile} from '../types/divtara.ts';

/**
 * Returns true if the profile contains completed onboarding / core birth details.
 * A returning user with saved birth details must NEVER be routed back to onboarding.
 */
export function isProfileComplete(profile: FirestoreUserProfile | null | undefined): boolean {
  if (!profile) return false;
  if (profile.onboardingCompleted === true) return true;
  const hasName = typeof profile.name === 'string' && profile.name.trim().length > 0;
  const hasBirthDate =
    typeof profile.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(profile.birthDate.trim());
  const hasBirthPlace = Boolean(
    profile.birthPlace &&
      typeof profile.birthPlace.city === 'string' &&
      profile.birthPlace.city.trim().length > 0
  );
  return hasName && hasBirthDate && hasBirthPlace;
}

export function hasProfileConsent(profile: FirestoreUserProfile | null | undefined): boolean {
  if (!profile) return false;
  if (isProfileComplete(profile)) return true;
  return Boolean(profile.consent?.isOver18 && profile.consent?.acceptedDataUse);
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeTwoProfiles(
  primary: FirestoreUserProfile,
  secondary: FirestoreUserProfile
): FirestoreUserProfile {
  const complete = isProfileComplete(primary) || isProfileComplete(secondary);
  const consentAccepted = hasProfileConsent(primary) || hasProfileConsent(secondary);
  const primaryUpdated = parseTimestampMs(primary.updatedAt);
  const secondaryUpdated = parseTimestampMs(secondary.updatedAt);
  const newerPrefSource = secondaryUpdated > primaryUpdated ? secondary : primary;
  const olderPrefSource = secondaryUpdated > primaryUpdated ? primary : secondary;

  return {
    ...secondary,
    ...primary,
    uid: primary.uid || secondary.uid,
    phone: primary.phone || secondary.phone,
    name: primary.name?.trim() ? primary.name : secondary.name,
    birthDate: primary.birthDate?.trim() ? primary.birthDate : secondary.birthDate,
    birthTime: primary.birthTime !== undefined ? primary.birthTime : secondary.birthTime,
    timeConfidence: primary.timeConfidence ?? secondary.timeConfidence,
    birthPlace: primary.birthPlace ?? secondary.birthPlace,
    situation: primary.situation ?? secondary.situation,
    primaryFocus: newerPrefSource.primaryFocus ?? olderPrefSource.primaryFocus,
    secondaryFocus:
      newerPrefSource.secondaryFocus !== undefined
        ? newerPrefSource.secondaryFocus
        : olderPrefSource.secondaryFocus,
    activeHomeTab: newerPrefSource.activeHomeTab ?? olderPrefSource.activeHomeTab,
    coachMarkDismissed:
      Boolean(primary.coachMarkDismissed) || Boolean(secondary.coachMarkDismissed),
    pillarRatings: primary.pillarRatings ?? secondary.pillarRatings,
    unsettledNote: primary.unsettledNote ?? secondary.unsettledNote,
    contextAnswers: primary.contextAnswers ?? secondary.contextAnswers,
    contextMultiAnswers: primary.contextMultiAnswers ?? secondary.contextMultiAnswers,
    incomeSources: primary.incomeSources ?? secondary.incomeSources,
    dependents: primary.dependents ?? secondary.dependents,
    biggestWorries: primary.biggestWorries ?? secondary.biggestWorries,
    note: primary.note ?? secondary.note,
    intakeAnswers:
      primary.intakeAnswers || secondary.intakeAnswers
        ? {...(secondary.intakeAnswers ?? {}), ...(primary.intakeAnswers ?? {})}
        : undefined,
    intakeByPillar:
      primary.intakeByPillar || secondary.intakeByPillar
        ? {...(secondary.intakeByPillar ?? {}), ...(primary.intakeByPillar ?? {})}
        : undefined,
    language: newerPrefSource.language ?? olderPrefSource.language,
    consent: {
      isOver18: consentAccepted,
      acceptedDataUse: consentAccepted,
      policyVersion:
        primary.consent?.policyVersion ||
        secondary.consent?.policyVersion ||
        '2026-04-dpdp-v1',
      acceptedAt: primary.consent?.acceptedAt ?? secondary.consent?.acceptedAt ?? null,
    },
    onboardingCompleted: complete,
    createdAt: primary.createdAt ?? secondary.createdAt ?? null,
    updatedAt:
      secondaryUpdated > primaryUpdated
        ? (secondary.updatedAt ?? primary.updatedAt ?? null)
        : (primary.updatedAt ?? secondary.updatedAt ?? null),
  };
}

/**
 * Authoritatively merges server API profile and client Firestore profile on reload.
 * Rules:
 * - A complete profile ALWAYS wins over a missing or partial (preferences-only) profile.
 * - When both are complete, the newer record wins while preserving any fields only present on the other.
 * - When neither is complete, a consented profile wins over an unconsented partial record.
 */
export function mergeAuthoritativeProfiles(
  serverProfile: FirestoreUserProfile | null | undefined,
  clientProfile: FirestoreUserProfile | null | undefined
): FirestoreUserProfile | null {
  const s = serverProfile ?? null;
  const c = clientProfile ?? null;
  if (!s && !c) return null;
  if (s && !c) {
    return hasProfileConsent(s) || isProfileComplete(s)
      ? {...s, onboardingCompleted: isProfileComplete(s)}
      : null;
  }
  if (!s && c) {
    return hasProfileConsent(c) || isProfileComplete(c)
      ? {...c, onboardingCompleted: isProfileComplete(c)}
      : null;
  }

  const serverComplete = isProfileComplete(s);
  const clientComplete = isProfileComplete(c);

  if (serverComplete && !clientComplete) {
    return mergeTwoProfiles(s!, c!);
  }
  if (!serverComplete && clientComplete) {
    return mergeTwoProfiles(c!, s!);
  }
  if (serverComplete && clientComplete) {
    const sMs = parseTimestampMs(s!.updatedAt);
    const cMs = parseTimestampMs(c!.updatedAt);
    return cMs > sMs ? mergeTwoProfiles(c!, s!) : mergeTwoProfiles(s!, c!);
  }

  const serverConsented = hasProfileConsent(s);
  const clientConsented = hasProfileConsent(c);
  if (serverConsented && !clientConsented) return mergeTwoProfiles(s!, c!);
  if (!serverConsented && clientConsented) return mergeTwoProfiles(c!, s!);
  if (serverConsented && clientConsented) {
    const sMs = parseTimestampMs(s!.updatedAt);
    const cMs = parseTimestampMs(c!.updatedAt);
    return cMs > sMs ? mergeTwoProfiles(c!, s!) : mergeTwoProfiles(s!, c!);
  }

  return null;
}

/**
 * True when client Firestore holds a complete profile that the server doesn't have yet
 * (e.g., server restarted in memory-fallback mode during preview).
 */
export function shouldResyncClientProfileToServer(
  serverProfile: FirestoreUserProfile | null | undefined,
  clientProfile: FirestoreUserProfile | null | undefined
): boolean {
  return isProfileComplete(clientProfile) && !isProfileComplete(serverProfile);
}
