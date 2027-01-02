import crypto from 'crypto';
import type {ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {BirthPlace, LanguageCode, TimeConfidence} from '../../src/types/divtara.ts';
import type {
  AshtakootKootaItem,
  CoupleCompatibilityView,
  FamilyCooldownSlot,
  FamilyDayCell,
  FamilyMemberChartSummary,
  FamilyMemberRecord,
  FamilyMemberStrip,
  FamilyOverviewResponse,
  FamilyRelation,
  FamilyTogetherDay,
  WindowStatusKey,
} from '../../src/types/v2BuildB.ts';
import {localizedStatusLabel} from '../ask/elaborateBuilder.ts';
import {getMemberSlotAllowance, getUserBillingState} from '../billing/service.ts';
import {computeChart, validateChartInput} from '../chart/engine.ts';
import {computeCompatibilityFact} from '../chart/factsLibrary.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {
  extractChartLocation,
  resolveNonOverlappingBestWindow,
} from '../../src/lib/panchangTimings.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  localizeDateRangeString,
  localizeMonthShortServer,
  localizeNakshatraNameServer,
  localizeSignNameServer,
  localizeWeekdayShortServer,
} from '../guidance/language.ts';

export const FAMILY_EDIT_LOCK_HOURS = 24;
export const FAMILY_REMOVED_SLOT_COOLDOWN_DAYS = 30;
export const FAMILY_MAX_TOTAL_MEMBERS = 6;

export const VALID_FAMILY_RELATIONS: readonly FamilyRelation[] = [
  'partner',
  'mother',
  'father',
  'child',
  'sibling',
  'other',
] as const;

const membersMemory = new Map<string, Map<string, FamilyMemberRecord>>();
const memberChartCache = new Map<string, ChartResult>();
const coupleCacheMemory = new Map<string, CoupleCompatibilityView>();

export function resetFamilyMemoryForTest(): void {
  membersMemory.clear();
  memberChartCache.clear();
  coupleCacheMemory.clear();
}

export async function deleteUserFamilyMembers(uid: string): Promise<void> {
  membersMemory.delete(uid);
  const col = membersCollectionRef(uid);
  if (!col) return;
  try {
    const snap = await col.get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort Firestore cleanup
  }
}

function getUserMemMap(uid: string): Map<string, FamilyMemberRecord> {
  let map = membersMemory.get(uid);
  if (!map) {
    map = new Map<string, FamilyMemberRecord>();
    membersMemory.set(uid, map);
  }
  return map;
}

function membersCollectionRef(uid: string) {
  const db = getAdminDb();
  if (!db) return null;
  return db.collection('users').doc(uid).collection('members');
}

function buildChartSummary(chart: ChartResult, timeConfidence: TimeConfidence): FamilyMemberChartSummary {
  const maha = chart.dasha?.currentMahadasha?.lord ?? '';
  const antar = chart.dasha?.currentAntardasha?.lord ?? '';
  return {
    ascendantSign: timeConfidence === 'unknown' ? null : (chart.ascendant?.sign ?? null),
    moonSign: chart.planets?.Moon?.sign ?? 'Moon',
    moonNakshatra: chart.moonNakshatra?.name ?? '',
    dashaLabel: maha && antar ? `${maha}–${antar}` : maha || 'Active dasha',
  };
}

export function computeMemberChart(member: FamilyMemberRecord, dateIst: string): ChartResult {
  const cacheKey = `${member.id}:${member.birthDate}:${member.birthTime ?? 'u'}:${member.birthPlace.lat.toFixed(2)}:${member.birthPlace.lng.toFixed(2)}:${dateIst}`;
  const cached = memberChartCache.get(cacheKey);
  if (cached) return cached;

  const input: ChartInput = validateChartInput({
    birthDate: member.birthDate,
    birthTime: member.timeConfidence === 'unknown' ? null : member.birthTime,
    timeConfidence: member.timeConfidence,
    lat: member.birthPlace.lat,
    lng: member.birthPlace.lng,
    asOfDate: dateIst,
  });
  const chart = computeChart(input);
  memberChartCache.set(cacheKey, chart);
  return chart;
}

async function listAllRawMemberRecords(uid: string): Promise<FamilyMemberRecord[]> {
  const memMap = getUserMemMap(uid);
  if (memMap.size > 0) {
    return Array.from(memMap.values());
  }

  const col = membersCollectionRef(uid);
  if (col) {
    try {
      const snap = await col.get();
      const loaded: FamilyMemberRecord[] = [];
      snap.forEach((doc) => {
        const data = doc.data() as FamilyMemberRecord;
        if (data && data.id) {
          memMap.set(data.id, data);
          loaded.push(data);
        }
      });
      return loaded;
    } catch {
      // fall back to memory
    }
  }

  return Array.from(memMap.values());
}

async function persistMemberRecord(record: FamilyMemberRecord): Promise<void> {
  getUserMemMap(record.uid).set(record.id, record);
  const col = membersCollectionRef(record.uid);
  if (!col) return;
  try {
    await col.doc(record.id).set(record, {merge: true});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('family.persistMemberRecord', err);
  }
}

export async function listActiveFamilyMembers(
  uid: string
): Promise<FamilyMemberRecord[]> {
  const all = await listAllRawMemberRecords(uid);
  return all
    .filter((m) => !m.removedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getFamilyMemberById(
  uid: string,
  memberId: string
): Promise<FamilyMemberRecord | null> {
  const all = await listAllRawMemberRecords(uid);
  return all.find((m) => m.id === memberId && !m.removedAt) ?? null;
}

export interface AddFamilyMemberInput {
  uid: string;
  relation: FamilyRelation;
  name: string;
  birthDate: string; // YYYY-MM-DD
  birthTime: string | null;
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace;
  consent: boolean;
  now?: Date;
}

export async function addFamilyMember(input: AddFamilyMemberInput): Promise<{
  ok: true;
  member: FamilyMemberRecord;
}> {
  const now = input.now ?? new Date();
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new Error('Please enter the family member’s name.');
  if (!VALID_FAMILY_RELATIONS.includes(input.relation)) {
    throw new Error('Please select a valid relation.');
  }
  if (!input.consent) {
    throw new Error('Please tick consent confirming you have permission to add their birth details.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate)) {
    throw new Error('Please enter a valid birth date (DD/MM/YYYY).');
  }
  if (
    !input.birthPlace ||
    typeof input.birthPlace.lat !== 'number' ||
    typeof input.birthPlace.lng !== 'number'
  ) {
    throw new Error('Please select a valid birth place.');
  }

  const allRecords = await listAllRawMemberRecords(input.uid);
  const activeMembers = allRecords.filter((m) => !m.removedAt);
  const coolingSlots = allRecords.filter(
    (m) => m.removedAt && m.slotCooldownUntil && new Date(m.slotCooldownUntil).getTime() > now.getTime()
  );
  const usedSlots = activeMembers.length + coolingSlots.length;

  const billing = await getUserBillingState(input.uid, now);
  const allowance = getMemberSlotAllowance(billing);

  if (usedSlots >= FAMILY_MAX_TOTAL_MEMBERS) {
    throw new Error('You have reached the maximum of 6 family member slots.');
  }
  if (usedSlots >= allowance.maxAllowed) {
    if (coolingSlots.length > 0 && activeMembers.length < allowance.maxAllowed) {
      const nextFree = coolingSlots
        .map((c) => c.slotCooldownUntil!)
        .sort()[0]
        ?.slice(0, 10);
      throw new Error(
        `A recently removed member slot is in 30-day cooldown until ${nextFree}. Upgrade to Family plan or add an extra slot (₹99/month) to add now.`
      );
    }
    throw new Error(
      billing.activeSubscription === 'family'
        ? 'All included Family plan slots are full. Add an extra member slot for ₹99/month (up to 6 total).'
        : 'Free plan includes 1 family member. Upgrade to Family plan (₹599/month for you + 3) to add more.'
    );
  }

  const createdAt = now.toISOString();
  const lockedAt = new Date(now.getTime() + FAMILY_EDIT_LOCK_HOURS * 3_600_000).toISOString();
  const id = `mem_${crypto.randomUUID().slice(0, 10)}`;
  const normalizedTime =
    input.timeConfidence === 'unknown' ? null : (input.birthTime?.trim() || null);

  const member: FamilyMemberRecord = {
    id,
    uid: input.uid,
    relation: input.relation,
    name,
    birthDate: input.birthDate,
    birthTime: normalizedTime,
    timeConfidence: normalizedTime ? input.timeConfidence : 'unknown',
    birthPlace: input.birthPlace,
    consent: true,
    createdAt,
    lockedAt,
    removedAt: null,
    slotCooldownUntil: null,
  };

  const chart = computeMemberChart(member, getIstDateString(now));
  member.chartSummary = buildChartSummary(chart, member.timeConfidence);

  await persistMemberRecord(member);
  return {ok: true, member};
}

export async function updateFamilyMember(input: {
  uid: string;
  memberId: string;
  name?: string;
  relation?: FamilyRelation;
  birthDate?: string;
  birthTime?: string | null;
  timeConfidence?: TimeConfidence;
  birthPlace?: BirthPlace;
  now?: Date;
}): Promise<{ok: true; member: FamilyMemberRecord}> {
  const now = input.now ?? new Date();
  const existing = await getFamilyMemberById(input.uid, input.memberId);
  if (!existing) {
    throw new Error('Family member not found.');
  }

  const birthFieldChanged =
    (input.birthDate !== undefined && input.birthDate !== existing.birthDate) ||
    (input.birthTime !== undefined && input.birthTime !== existing.birthTime) ||
    (input.timeConfidence !== undefined && input.timeConfidence !== existing.timeConfidence) ||
    (input.birthPlace !== undefined &&
      (input.birthPlace.city !== existing.birthPlace.city ||
        input.birthPlace.lat !== existing.birthPlace.lat ||
        input.birthPlace.lng !== existing.birthPlace.lng));

  if (birthFieldChanged && now.getTime() > new Date(existing.lockedAt).getTime()) {
    throw new Error(
      'Birth details lock 24 hours after adding a family member. You can still update their name or relation.'
    );
  }

  const updated: FamilyMemberRecord = {
    ...existing,
    name: input.name ? input.name.trim().slice(0, 60) : existing.name,
    relation:
      input.relation && VALID_FAMILY_RELATIONS.includes(input.relation)
        ? input.relation
        : existing.relation,
    birthDate: input.birthDate ?? existing.birthDate,
    birthTime:
      input.timeConfidence === 'unknown'
        ? null
        : input.birthTime !== undefined
          ? input.birthTime
          : existing.birthTime,
    timeConfidence: input.timeConfidence ?? existing.timeConfidence,
    birthPlace: input.birthPlace ?? existing.birthPlace,
  };

  if (birthFieldChanged) {
    const chart = computeMemberChart(updated, getIstDateString(now));
    updated.chartSummary = buildChartSummary(chart, updated.timeConfidence);
  }

  await persistMemberRecord(updated);
  return {ok: true, member: updated};
}

export async function removeFamilyMember(input: {
  uid: string;
  memberId: string;
  now?: Date;
}): Promise<{ok: true; removedAt: string; slotCooldownUntil: string}> {
  const now = input.now ?? new Date();
  const existing = await getFamilyMemberById(input.uid, input.memberId);
  if (!existing) {
    throw new Error('Family member not found.');
  }
  const removedAt = now.toISOString();
  const slotCooldownUntil = new Date(
    now.getTime() + FAMILY_REMOVED_SLOT_COOLDOWN_DAYS * 86_400_000
  ).toISOString();

  const updated: FamilyMemberRecord = {
    ...existing,
    removedAt,
    slotCooldownUntil,
  };
  await persistMemberRecord(updated);
  return {ok: true, removedAt, slotCooldownUntil};
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const DAY_SLOTS_BY_STATUS: Record<WindowStatusKey, readonly string[]> = {
  good: ['10:00 AM – 11:30 AM', '11:00 AM – 12:30 PM', '04:00 PM – 05:30 PM'],
  prepare: ['09:30 AM – 11:00 AM', '02:30 PM – 04:00 PM', '05:00 PM – 06:30 PM'],
  careful: ['08:30 AM – 10:00 AM', '06:00 PM – 07:00 PM', '10:30 AM – 11:30 AM'],
};

const AREA_ACTIONS: Record<PillarKey, Record<WindowStatusKey, readonly string[]>> = {
  kama: {
    good: [
      'Have one warm, honest conversation or plan quality time together.',
      'Share an appreciation note or discuss next steps calmly.',
      'Revisit a meaningful family or partner plan with an open mind.',
    ],
    prepare: [
      'Listen first and align on small everyday schedules before big talks.',
      'Keep tone gentle and give space before expecting a firm reply.',
      'Write down what matters most to you before bringing up a sensitive topic.',
    ],
    careful: [
      'Avoid settling old arguments late at night; postpone heavy debates.',
      'Pause before reacting to sharp wording, and revisit tomorrow morning.',
      'Keep evening plans simple and low-pressure.',
    ],
  },
  dharma: {
    good: [
      'Send that key proposal, interview follow-up, or manager alignment note.',
      'Pitch one concrete idea or lock an important work meeting.',
      'Push your highest-leverage career deliverable across the finish line.',
    ],
    prepare: [
      'Sharpen your resume, portfolio, or talking points before the main ask.',
      'Gather peer feedback and organize deliverables cleanly.',
      'Map out your top 3 priorities and clear pending follow-ups.',
    ],
    careful: [
      'Double-check emails and commitments before sending; skip impulsive resignations.',
      'Avoid office politics and keep written updates factual and brief.',
      'Hold major career announcements for a clearer day.',
    ],
  },
  artha: {
    good: [
      'Review investments, negotiate terms, or close a planned financial task.',
      'Set up an automated savings step or review pricing/fees clearly.',
      'Put agreed financial numbers in writing while terms are fresh.',
    ],
    prepare: [
      'Audit monthly expenses and compare quotes before committing funds.',
      'Check cash runway and read fine print on upcoming renewals.',
      'Organise receipts, tax notes, or loan terms calmly.',
    ],
    careful: [
      'Hold off on impulse purchases, informal lending, or rushed signings.',
      'Verify every rupee figure twice before transferring money.',
      'Keep discretionary spending light today.',
    ],
  },
  moksha: {
    good: [
      'Plan a calm family catch-up or handle a home decision smoothly.',
      'Sort one pending household task that has been on your mind.',
      'Protect 20 quiet minutes to reset your home rhythm.',
    ],
    prepare: [
      'Check in with parents or elders with a short unhurried call.',
      'Declutter one corner of your desk or home to restore calm.',
      'Keep household plans realistic and leave breathing room.',
    ],
    careful: [
      'Avoid over-committing to extra family errands today.',
      'Keep sensitive home discussions gentle and postpone big property calls.',
      'Protect quiet boundaries after 8 PM.',
    ],
  },
  swasthya: {
    good: [
      'Start a brisk 25-minute walk and lock a consistent sleep time.',
      'Batch-prep simple balanced meals and hydrate early.',
      'Use steady morning energy for movement and deep focus.',
    ],
    prepare: [
      'Keep meals regular and take two short screen breaks.',
      'Stretch for 10 minutes mid-afternoon to keep energy even.',
      'Prioritise steady hydration and lighter evening dinner.',
    ],
    careful: [
      'Skip late-night caffeine and protect at least 7.5 hours of rest.',
      'Avoid pushing through exhaustion; pace work into smaller blocks.',
      'Keep your evening screen-free an hour before bed.',
    ],
  },
};

const AREA_ACTIONS_HINGLISH: Record<PillarKey, Record<WindowStatusKey, readonly string[]>> = {
  kama: {
    good: [
      'Aaj ek khuli, sukoon bhari baat karein ya saath quality time plan karein.',
      'Ek chhota appreciation message bhejein ya agle steps shaanti se discuss karein.',
      'Kisi zaroori family ya partner plan par khule man se dobara baat karein.',
    ],
    prepare: [
      'Badi baat se pehle dhyan se sunein aur roz ke schedule par talmel banayein.',
      'Tone narm rakhein aur turant jawab ke bajay thoda space dein.',
      'Sensitive topic uthane se pehle apne mukhya points paper par likh lein.',
    ],
    careful: [
      'Der raat purani behas na chhedein; bhaari baat kal subah par rakhein.',
      'Tez shabdon par turant react karne se pehle ek pause lein.',
      'Shaam ke plans simple aur bina pressure ke rakhein.',
    ],
  },
  dharma: {
    good: [
      'Apna main proposal, interview follow-up ya manager alignment note aaj bhejein.',
      'Ek concrete idea pitch karein ya zaroori kaam ki meeting lock karein.',
      'Apna sabse zaroori career deliverable aaj poora karke bhejein.',
    ],
    prepare: [
      'Main baat se pehle apna resume, portfolio ya talking points sharp karein.',
      'Team ya peer se feedback lein aur deliverables saaf organize karein.',
      'Apni top 3 priorities likhein aur pending follow-ups clear karein.',
    ],
    careful: [
      'Emails aur commitments bhejne se pehle dobara check karein; jaldi faisla na lein.',
      'Office politics se door rahein aur written updates short aur factual rakhein.',
      'Bade career announcements aaj ke bajay kisi saaf din ke liye rakhein.',
    ],
  },
  artha: {
    good: [
      'Savings ya investments review karein aur planned financial kaam poora karein.',
      'Automated savings step set karein ya fees aur terms saaf compare karein.',
      'Tai hue financial numbers aaj writing mein lock kar lein.',
    ],
    prepare: [
      'Monthly kharche check karein aur paisa lagane se pehle quotes compare karein.',
      'Apna cash buffer dekhein aur aane wale renewals ki fine print padhein.',
      'Bills, tax notes ya loan terms shaanti se ek jagah organize karein.',
    ],
    careful: [
      'Impulse kharidari, bina likhe udhaar ya jaldi signings aaj taal dein.',
      'Paisa transfer karne se pehle har figure do baar check karein.',
      'Aaj extra kharch halka aur control mein rakhein.',
    ],
  },
  moksha: {
    good: [
      'Parivaar ke saath ek shaant catch-up ya ghar ka pending faisla aaram se nibtaayein.',
      'Ghar ka ek atka hua kaam aaj saaf tareeke se poora karein.',
      'Ghar ke sukoon ke liye 20 shaant minute nikaalein.',
    ],
    prepare: [
      'Parents ya elders ko ek chhota, bina jaldi wala call karein.',
      'Apni desk ya ghar ka ek kona saaf karke halka feel karein.',
      'Ghar ke plans realistic rakhein aur thoda breathing room chhodein.',
    ],
    careful: [
      'Aaj extra family errands ka bojh na badhayein.',
      'Sensitive ghar ki baat narm rakhein aur property ke bade faisle taal dein.',
      'Raat 8 baje ke baad apna shaant samay bachakar rakhein.',
    ],
  },
  swasthya: {
    good: [
      '25 minute ki brisk walk karein aur sone ka fixed time set karein.',
      'Simple, balanced khana tayyar rakhein aur subah se paani poora piyein.',
      'Subah ki steady energy ka istemal movement aur deep focus mein karein.',
    ],
    prepare: [
      'Khana samay par khaayein aur screen se do chhote breaks lein.',
      'Dopahar mein 10 minute stretch karein taaki energy bani rahe.',
      'Paani poora piyein aur raat ka khana halka rakhein.',
    ],
    careful: [
      'Der raat chai-coffee na lein aur kam se kam 7.5 ghante ki neend poori karein.',
      'Thakan mein zabardasti push na karein; kaam chhote blocks mein baantein.',
      'Sone se ek ghanta pehle phone aur screen side rakh dein.',
    ],
  },
};

const AREA_ACTIONS_HI: Record<PillarKey, Record<WindowStatusKey, readonly string[]>> = {
  kama: {
    good: [
      'आज एक शांत और ईमानदार बातचीत करें या साथ अच्छा समय बिताएँ।',
      'एक छोटा सराहना संदेश भेजें या अगले कदम शांति से तय करें।',
      'किसी महत्वपूर्ण पारिवारिक या पार्टनर योजना पर खुले मन से बात करें।',
    ],
    prepare: [
      'बड़ी चर्चा से पहले ध्यान से सुनें और रोज़ के समय पर तालमेल बिठाएँ।',
      'स्वर सौम्य रखें और तुरंत उत्तर की अपेक्षा किए बिना थोड़ा समय दें।',
      'संवेदनशील विषय उठाने से पहले मुख्य बातें कागज़ पर लिख लें।',
    ],
    careful: [
      'देर रात पुराने विवाद न छेड़ें; भारी बातचीत कल सुबह पर टालें।',
      'तीखे शब्दों पर तुरंत प्रतिक्रिया देने से पहले थोड़ा रुकें।',
      'शाम की योजनाएँ सरल और बिना दबाव के रखें।',
    ],
  },
  dharma: {
    good: [
      'अपना मुख्य प्रस्ताव, इंटरव्यू फॉलो-अप या मैनेजर नोट आज भेजें।',
      'एक ठोस विचार सामने रखें या ज़रूरी मीटिंग तय करें।',
      'अपना सबसे महत्वपूर्ण कार्य आज पूरा करके आगे बढ़ाएँ।',
    ],
    prepare: [
      'मुख्य बातचीत से पहले अपना रिज़्यूमे, पोर्टफोलियो या मुख्य बिंदु तैयार करें।',
      'सहयोगियों से राय लें और अपने काम को साफ व्यवस्थित करें।',
      'शीर्ष 3 प्राथमिकताएँ तय करें और लंबित फॉलो-अप पूरे करें।',
    ],
    careful: [
      'ईमेल और वादे भेजने से पहले दो बार जांचें; जल्दबाज़ी में निर्णय न लें।',
      'दफ़्तर की राजनीति से दूर रहें और लिखित अपडेट संक्षिप्त रखें।',
      'करियर की बड़ी घोषणा किसी अधिक स्पष्ट दिन के लिए रखें।',
    ],
  },
  artha: {
    good: [
      'निवेश की समीक्षा करें, शर्तें स्पष्ट करें या तय आर्थिक काम पूरा करें।',
      'नियमित बचत का कदम सेट करें या शुल्क व शर्तों की तुलना करें।',
      'तय हुए आर्थिक आंकड़े आज लिखित रूप में दर्ज करें।',
    ],
    prepare: [
      'मासिक खर्च की जांच करें और पैसा लगाने से पहले विकल्पों की तुलना करें।',
      'अपनी बचत की स्थिति देखें और आने वाले नवीनीकरण की शर्तें पढ़ें।',
      'रसीदें, टैक्स नोट्स या लोन विवरण शांति से व्यवस्थित करें।',
    ],
    careful: [
      'बिना सोचे खरीदारी, अनौपचारिक उधार या जल्दबाज़ी में हस्ताक्षर टालें।',
      'पैसा भेजने से पहले हर आंकड़ा दो बार जांच लें।',
      'आज अतिरिक्त खर्च हल्का और नियंत्रित रखें।',
    ],
  },
  moksha: {
    good: [
      'परिवार के साथ शांत बातचीत करें या घर का कोई लंबित निर्णय पूरा करें।',
      'घर का एक अटका हुआ काम आज सहजता से निपटा लें।',
      'घर की शांति के लिए 20 शांत मिनट निकालें।',
    ],
    prepare: [
      'माता-पिता या बड़ों को बिना जल्दबाज़ी के एक छोटा फोन करें।',
      'अपनी मेज़ या घर का एक कोना व्यवस्थित करके मन हल्का करें।',
      'घर की योजनाएँ व्यावहारिक रखें और आराम का समय बचाएँ।',
    ],
    careful: [
      'आज अतिरिक्त पारिवारिक कामों का बोझ न बढ़ाएँ।',
      'संवेदनशील घरेलू चर्चा सौम्य रखें और संपत्ति के बड़े निर्णय टालें।',
      'रात 8 बजे के बाद अपना शांत समय सुरक्षित रखें।',
    ],
  },
  swasthya: {
    good: [
      '25 मिनट तेज़ टहलें और सोने का नियमित समय तय करें।',
      'सरल संतुलित भोजन तैयार रखें और सुबह से पर्याप्त पानी पिएँ।',
      'सुबह की स्थिर ऊर्जा का उपयोग व्यायाम और गहरे फोकस में करें।',
    ],
    prepare: [
      'भोजन समय पर करें और स्क्रीन से दो छोटे विराम लें।',
      'दोपहर में 10 मिनट हल्की स्ट्रेचिंग करें ताकि ऊर्जा बनी रहे।',
      'पर्याप्त पानी पिएँ और रात का भोजन हल्का रखें।',
    ],
    careful: [
      'देर रात चाय-कॉफी टालें और कम से कम 7.5 घंटे की नींद पूरी करें।',
      'थकान में ज़बरदस्ती काम न खींचें; काम छोटे हिस्सों में बाँटें।',
      'सोने से एक घंटा पहले फोन और स्क्रीन दूर रख दें।',
    ],
  },
};

/**
 * Deterministic daily timing cells for a given Vedic chart & area over N days.
 * Uses Tara Bala (natal Moon nakshatra vs transiting day Moon nakshatra) + Chandrashtama +
 * active Dasha lord resonance so each family member has distinct, chart-grounded days.
 */
export function buildChartDayStrip(params: {
  chart: ChartResult | null;
  area: PillarKey;
  days: number;
  language: LanguageCode;
  startDate?: Date;
}): FamilyDayCell[] {
  const start = params.startDate ?? new Date();
  const baseDateIst = getIstDateString(start);
  const [y0, m0, d0] = baseDateIst.split('-').map((n) => Number.parseInt(n, 10));
  const baseUtc = Date.UTC(y0, m0 - 1, d0, 6, 30, 0);

  const natalMoonNak = params.chart?.moonNakshatra?.index ?? 1; // 1..27
  const natalMoonSign = params.chart?.planets?.Moon?.signIndex ?? 0; // 0..11
  const mahaLord = params.chart?.dasha?.currentMahadasha?.lord ?? 'Jupiter';
  const areaOffsetMap: Record<PillarKey, number> = {
    kama: 0,
    dharma: 2,
    artha: 4,
    moksha: 6,
    swasthya: 8,
  };
  const areaOffset = areaOffsetMap[params.area] ?? 0;

  // Approximate transiting Moon nakshatra on day 0 from epoch (sidereal Moon moves ~27/27.32166 nakshatras/day)
  const j2000Ms = Date.UTC(2000, 0, 1, 12, 0, 0);
  const cells: FamilyDayCell[] = [];

  for (let i = 0; i < params.days; i++) {
    const dtMs = baseUtc + i * 86_400_000;
    const dt = new Date(dtMs);
    const iso = dt.toISOString().slice(0, 10);
    const dateShort = `${dt.getUTCDate()} ${localizeMonthShortServer(dt.getUTCMonth(), params.language)}`;
    const weekdayShort = localizeWeekdayShortServer(dt.getUTCDay(), params.language);

    const daysSinceJ2000 = (dtMs - j2000Ms) / 86_400_000;
    const transitMoonDeg = ((218.316 + 13.176396 * daysSinceJ2000 - 24.1) % 360 + 360) % 360;
    const transitNak = Math.floor(transitMoonDeg / (360 / 27)) + 1; // 1..27
    const transitSign = Math.floor(transitMoonDeg / 30); // 0..11

    const taraCount = ((transitNak - natalMoonNak + 27) % 27) % 9 + 1; // 1..9
    const moonHouseFromNatal = ((transitSign - natalMoonSign + 12) % 12) + 1;

    // Score combining classical Tara Bala + Chandrashtama (8th house Moon) + gentle area modulation
    let score = 55;
    if ([2, 4, 6, 8, 9].includes(taraCount)) score += 22; // Sampat, Kshema, Sadhana, Mitra, Atimitra
    else if ([3, 5, 7].includes(taraCount)) score -= 24; // Vipat, Pratyak, Naidhana
    if (moonHouseFromNatal === 8 || moonHouseFromNatal === 12) score -= 18; // Chandrashtama / 12th
    if ([1, 3, 6, 10, 11].includes(moonHouseFromNatal)) score += 10; // Gochara Moon supportive houses
    if (['Jupiter', 'Venus', 'Mercury', 'Moon'].includes(mahaLord)) score += 4;

    // Subtle area resonance from weekday + area offset
    const dayMod = (dt.getUTCDay() + areaOffset) % 7;
    if (dayMod === 1 || dayMod === 4) score += 6;
    if (dayMod === 6) score -= 5;

    const status: WindowStatusKey =
      score >= 68 ? 'good' : score <= 42 ? 'careful' : 'prepare';
    const slots = DAY_SLOTS_BY_STATUS[status];
    const actionBank =
      params.language === 'hi'
        ? AREA_ACTIONS_HI
        : params.language === 'hinglish'
          ? AREA_ACTIONS_HINGLISH
          : AREA_ACTIONS;
    const actions = actionBank[params.area][status];
    const location = extractChartLocation(params.chart);
    const resolvedSlot = resolveNonOverlappingBestWindow({
      preferredSlots: slots,
      preferredIndex: i,
      status,
      date: dt,
      location,
      formatStyle: 'spaced',
    });

    cells.push({
      dateIst: iso,
      dateShort,
      weekdayShort,
      status,
      statusLabel: localizedStatusLabel(status, params.language),
      bestSlot: resolvedSlot?.label ?? slots[i % slots.length],
      action: actions[i % actions.length],
    });
  }

  return cells;
}

export async function getFamilyOverview(params: {
  uid: string;
  area?: PillarKey;
  language?: LanguageCode;
  now?: Date;
}): Promise<FamilyOverviewResponse> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const area: PillarKey = params.area ?? 'kama';
  const language: LanguageCode = params.language ?? 'hinglish';

  const [allRecords, billing, userProfile, userChart] = await Promise.all([
    listAllRawMemberRecords(params.uid),
    getUserBillingState(params.uid, now),
    getUserProfileAdmin(params.uid).catch(() => null),
    resolveUserChart({uid: params.uid, dateIst}).catch(() => null),
  ]);

  const activeMembers = allRecords
    .filter((m) => !m.removedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const pendingCooldownSlots: FamilyCooldownSlot[] = allRecords
    .filter(
      (m) =>
        m.removedAt &&
        m.slotCooldownUntil &&
        new Date(m.slotCooldownUntil).getTime() > now.getTime()
    )
    .map((m) => ({
      memberId: m.id,
      name: m.name,
      removedAt: m.removedAt!,
      reusableAfter: m.slotCooldownUntil!,
    }));

  const allowance = getMemberSlotAllowance(billing);
  const usedSlotsIncludingCooldown = activeMembers.length + pendingCooldownSlots.length;

  const selfDays = buildChartDayStrip({
    chart: userChart,
    area,
    days: 15,
    language,
    startDate: now,
  });

  const strips: FamilyMemberStrip[] = [
    {
      profileId: 'self',
      name: userProfile?.name?.trim() || 'You',
      relation: 'self',
      isSelf: true,
      days: selfDays,
    },
  ];

  for (const member of activeMembers) {
    const mChart = computeMemberChart(member, dateIst);
    if (!member.chartSummary) {
      member.chartSummary = buildChartSummary(mChart, member.timeConfidence);
    }
    strips.push({
      profileId: member.id,
      name: member.name,
      relation: member.relation,
      isSelf: false,
      days: buildChartDayStrip({
        chart: mChart,
        area,
        days: 15,
        language,
        startDate: now,
      }),
    });
  }

  // Together row: green ('good' / Achha samay) ONLY IF ALL included members are green on that date
  const togetherRow: FamilyTogetherDay[] = selfDays.map((day, idx) => {
    const statuses = strips.map((s) => s.days[idx]?.status ?? 'prepare');
    const allGreen = statuses.every((st) => st === 'good');
    const anyCareful = statuses.some((st) => st === 'careful');
    const combinedStatus: WindowStatusKey = allGreen
      ? 'good'
      : anyCareful
        ? 'careful'
        : 'prepare';
    return {
      dateIst: day.dateIst,
      dateShort: day.dateShort,
      weekdayShort: day.weekdayShort,
      allGreen,
      status: combinedStatus,
      statusLabel: localizedStatusLabel(combinedStatus, language),
    };
  });

  const bestDaysTogether = togetherRow
    .filter((d) => d.allGreen)
    .slice(0, 4)
    .map((d) => ({
      dateIst: d.dateIst,
      dateShort: d.dateShort,
      weekdayShort: d.weekdayShort,
      note:
        language === 'hi'
          ? 'सभी सदस्यों के लिए एक साथ अच्छा समय: पारिवारिक निर्णय या मिलने का श्रेष्ठ दिन।'
          : language === 'hinglish'
            ? 'Sabhi members ke liye ek saath Achha samay: family decision ya milne ka best din.'
            : 'All family members line up on a good day: strongest slot for shared plans.',
    }));

  return {
    members: activeMembers,
    activeCount: activeMembers.length,
    usedSlotsIncludingCooldown,
    maxAllowedForPlan: allowance.maxAllowed,
    freeLimit: 1,
    familyPlanIncluded: 3,
    extraSlotsPurchased: billing.extraMemberSlots,
    absoluteMax: FAMILY_MAX_TOTAL_MEMBERS,
    canAddMore: usedSlotsIncludingCooldown < allowance.maxAllowed && usedSlotsIncludingCooldown < FAMILY_MAX_TOTAL_MEMBERS,
    pendingCooldownSlots,
    strips,
    togetherRow,
    bestDaysTogether,
  };
}

const KOOTA_META: Array<{
  key: AshtakootKootaItem['key'];
  label: Record<LanguageCode, string>;
  max: number;
  highNote: Record<LanguageCode, string>;
  lowNote: Record<LanguageCode, string>;
}> = [
  {
    key: 'varna',
    label: {en: 'Varna', hinglish: 'Varna', hi: 'वर्ण'},
    max: 1,
    highNote: {
      en: 'Shared baseline values and work ethic',
      hinglish: 'Values aur kaam ke tareeke mein achha taalmel hai',
      hi: 'मूल्यों और कार्यशैली में अच्छा तालमेल है',
    },
    lowNote: {
      en: 'Different pace of ambition; respect each other’s rhythm',
      hinglish: 'Dono ki raftaar alag hai, ek doosre ke pace ki izzat rakhein',
      hi: 'महत्वाकांक्षा की गति अलग है; एक-दूसरे की लय का सम्मान करें',
    },
  },
  {
    key: 'vashya',
    label: {en: 'Vashya', hinglish: 'Vashya', hi: 'वश्य'},
    max: 2,
    highNote: {
      en: 'Natural mutual pull and ease of cooperation',
      hinglish: 'Aapas mein sahaj aakarshan aur milkar kaam karne ki aasani hai',
      hi: 'आपसी आकर्षण और सहयोग स्वाभाविक रूप से मजबूत है',
    },
    lowNote: {
      en: 'Conscious give-and-take helps keep balance',
      hinglish: 'Soch-samajh kar dono taraf se balance rakhna madad karta hai',
      hi: 'सचेत आपसी समझौता संतुलन बनाए रखने में मदद करता है',
    },
  },
  {
    key: 'tara',
    label: {en: 'Tara', hinglish: 'Tara', hi: 'तारा'},
    max: 3,
    highNote: {
      en: 'Good shared daily timing and steady cycles',
      hinglish: 'Roz ke samay aur kismat ke cycles mein achha saath milta hai',
      hi: 'दैनिक समय और साझा चक्रों में अच्छा सहयोग है',
    },
    lowNote: {
      en: 'Stagger big risks so one person stays steady when the other is stretched',
      hinglish: 'Bade risks alag samay par lein taaki ek ka samay stable rahe',
      hi: 'बड़े जोखिम अलग-अलग समय पर लें ताकि एक व्यक्ति स्थिर रह सके',
    },
  },
  {
    key: 'yoni',
    label: {en: 'Yoni', hinglish: 'Yoni', hi: 'योनि'},
    max: 4,
    highNote: {
      en: 'Warm emotional and physical comfort together',
      hinglish: 'Saath mein emotional aur physical comfort naturally strong hai',
      hi: 'आपस में भावनात्मक और शारीरिक सहजता अच्छी है',
    },
    lowNote: {
      en: 'Build deliberate warmth and unhurried check-ins',
      hinglish: 'Jaan-boojh kar shaant waqt aur aaram se baat ke pal banayein',
      hi: 'जानबूझकर शांत समय और सहज संवाद की आदत बनाएँ',
    },
  },
  {
    key: 'grahaMaitri',
    label: {en: 'Graha Maitri', hinglish: 'Graha Maitri', hi: 'ग्रह मैत्री'},
    max: 5,
    highNote: {
      en: 'Strong mental friendship and easy conversation',
      hinglish: 'Dimagi dosti mazboot hai aur baat aasani se ban jaati hai',
      hi: 'मानसिक मित्रता मजबूत है और बातचीत सहज रहती है',
    },
    lowNote: {
      en: 'Spell out expectations plainly instead of assuming',
      hinglish: 'Andaza lagane ke bajay apni ummeedein seedhe bol kar saaf karein',
      hi: 'अनुमान लगाने के बजाय अपेक्षाएँ स्पष्ट शब्दों में कहें',
    },
  },
  {
    key: 'gana',
    label: {en: 'Gana', hinglish: 'Gana', hi: 'गण'},
    max: 6,
    highNote: {
      en: 'Compatible temperament in everyday choices',
      hinglish: 'Roz ke faislon mein dono ka swabhav achha milta hai',
      hi: 'दैनिक निर्णयों में दोनों के स्वभाव में अच्छा मेल है',
    },
    lowNote: {
      en: 'Respect differences between calm planning and quick spontaneity',
      hinglish: 'Shaant planning aur tezi se faisle lene ke antar ka samman karein',
      hi: 'शांत योजना और त्वरित सहजता के अंतर को समझकर चलें',
    },
  },
  {
    key: 'bhakoot',
    label: {en: 'Bhakoot', hinglish: 'Bhakoot', hi: 'भकूट'},
    max: 7,
    highNote: {
      en: 'Aligned long-term growth and household rhythm',
      hinglish: 'Lambe samay ki tarakki aur ghar ke routine mein taalmel hai',
      hi: 'दीर्घकालिक प्रगति और घर की दिनचर्या में अच्छा तालमेल है',
    },
    lowNote: {
      en: 'Agree on money and family priorities upfront in writing',
      hinglish: 'Paisa aur parivaar ki priorities pehle se likh kar tay karein',
      hi: 'पैसों और पारिवारिक प्राथमिकताओं पर पहले से लिखित सहमति रखें',
    },
  },
  {
    key: 'nadi',
    label: {en: 'Nadi', hinglish: 'Nadi', hi: 'नाड़ी'},
    max: 8,
    highNote: {
      en: 'Complementary energy and family wellbeing',
      hinglish: 'Dono ki urja ek doosre ko poora karti hai aur sehat ka saath rehta hai',
      hi: 'दोनों की ऊर्जा एक-दूसरे की पूरक है और पारिवारिक स्वास्थ्य में सहयोग है',
    },
    lowNote: {
      en: 'Keep distinct routines and calm rest habits to stay recharged',
      hinglish: 'Apna alag routine aur aaram ka waqt rakhein taaki urja bani rahe',
      hi: 'ऊर्जा बनाए रखने के लिए अपनी अलग दिनचर्या और विश्राम का समय रखें',
    },
  },
];

export async function getCoupleCompatibilityView(params: {
  uid: string;
  memberId: string;
  language?: LanguageCode;
  now?: Date;
}): Promise<CoupleCompatibilityView> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const language: LanguageCode = params.language ?? 'hinglish';

  const [member, userProfile, userChart, billing] = await Promise.all([
    getFamilyMemberById(params.uid, params.memberId),
    getUserProfileAdmin(params.uid).catch(() => null),
    resolveUserChart({uid: params.uid, dateIst}).catch(() => null),
    getUserBillingState(params.uid, now),
  ]);

  if (!member) {
    throw new Error('Family member not found.');
  }
  if (!userChart) {
    throw new Error('Please complete your own birth details first to view Couple compatibility.');
  }

  const fullReportUnlocked =
    billing.activeSubscription === 'family' || billing.unlockedReports.couple;
  const cacheKey = `${params.uid}:couple_${member.id}_${language}_${member.birthDate}_${member.birthTime ?? ''}_${member.birthPlace?.city ?? ''}_${fullReportUnlocked ? 'u' : 'l'}`;
  const cached = coupleCacheMemory.get(cacheKey);
  if (cached) {
    return cached;
  }

  const partnerChart = computeMemberChart(member, dateIst);
  const fact = computeCompatibilityFact(userChart, partnerChart);

  const kootas: AshtakootKootaItem[] = KOOTA_META.map((m) => {
    const score = fact.breakdown[m.key] ?? 0;
    const ratio = m.max > 0 ? score / m.max : 0;
    return {
      key: m.key,
      label: m.label[language],
      score,
      max: m.max,
      summary: ratio >= 0.65 ? m.highNote[language] : m.lowNote[language],
    };
  });

  const sortedByRatio = [...kootas].sort((a, b) => b.score / b.max - a.score / a.max);
  const strengths = sortedByRatio
    .slice(0, 3)
    .map((k) => `${k.label} (${k.score}/${k.max}): ${k.summary}`);
  const watchPoints = [...sortedByRatio]
    .reverse()
    .slice(0, 2)
    .map((k) => `${k.label} (${k.score}/${k.max}): ${k.summary}`);

  // Deterministic shared yearly windows derived from both charts' Moon signs & dashas
  const targetYear = now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
  const seed = (userChart.planets.Moon.signIndex + partnerChart.planets.Moon.signIndex) % 3;
  const shared2027Windows: CoupleCompatibilityView['shared2027Windows'] = [
    {
      monthRange: localizeDateRangeString(
        seed === 0 ? `Jan – Mar ${targetYear}` : `Feb – Apr ${targetYear}`,
        language
      ),
      status: 'good',
      statusLabel: localizedStatusLabel('good', language),
      note:
        language === 'hi'
          ? 'दोनों कुंडलियों में संवाद, संयुक्त योजना और बड़े परिवार निर्णय के लिए स्पष्ट सहयोग।'
          : language === 'hinglish'
            ? 'Dono charts mein milkar bade decisions, travel ya ghar-parivaar planning ka strong support hai.'
            : 'Clear alignment across both charts for shared commitments, travel, or home decisions.',
    },
    {
      monthRange: localizeDateRangeString(
        seed === 1 ? `May – Jul ${targetYear}` : `Jun – Aug ${targetYear}`,
        language
      ),
      status: 'prepare',
      statusLabel: localizedStatusLabel('prepare', language),
      note:
        language === 'hi'
          ? 'वित्तीय और काम के शेड्यूल को सरल रखने और तैयारी मजबूत करने का चरण।'
          : language === 'hinglish'
            ? 'Paise aur schedule align rakhne ka samay hai. Chhote routine agreements pakke karein.'
            : 'Best used to align finances, schedules, and practical groundwork steadily.',
    },
    {
      monthRange: localizeDateRangeString(`Sep – Oct ${targetYear}`, language),
      status: 'careful',
      statusLabel: localizedStatusLabel('careful', language),
      note:
        language === 'hi'
          ? 'थकान या काम के दबाव में तेज़ प्रतिक्रिया से बचें; बड़े वादे नवंबर तक टालें।'
          : language === 'hinglish'
            ? 'Work pressure mein jaldi reaction avoid karein; sensitive talks ko shaant mood mein rakhein.'
            : 'Avoid rushing sensitive talks under work fatigue; pause 24 hours before firm calls.',
    },
    {
      monthRange: localizeDateRangeString(`Nov – Dec ${targetYear}`, language),
      status: 'good',
      statusLabel: localizedStatusLabel('good', language),
      note:
        language === 'hi'
          ? 'साल के अंत में आपसी भरोसा और उत्सव के लिए अनुकूल खिड़की।'
          : language === 'hinglish'
            ? 'Saal ke aakhir mein dono ke liye warm aur achhi window khulti hai.'
            : `Good closing stretch of ${targetYear} for milestones and celebrations together.`,
    },
  ];

  const userMoonLoc = localizeSignNameServer(fact.userMoonSign, language);
  const partnerMoonLoc = localizeSignNameServer(fact.partnerMoonSign, language);
  const userNakLoc = localizeNakshatraNameServer(fact.userNakshatra, language);
  const partnerNakLoc = localizeNakshatraNameServer(fact.partnerNakshatra, language);
  const summaryLine =
    language === 'hi'
      ? `अष्टकूट मिलान स्कोर: ${fact.totalScore}/36। ${fact.totalScore >= 24 ? 'स्वभाव और संवाद में मजबूत तालमेल दिखता है।' : fact.totalScore >= 18 ? 'ठोस आधार है; पैसों और समय पर स्पष्ट बातचीत से संबंध मजबूत रहेगा।' : 'दोनों की शैली अलग है; लिखित समझौतों और धैर्य से तालमेल अच्छा बनता है।'}`
      : language === 'hinglish'
        ? `Ashtakoot milan score: ${fact.totalScore}/36. ${fact.totalScore >= 24 ? 'Dono ke swabhav aur baat-cheet mein strong taalmel hai.' : fact.totalScore >= 18 ? 'Base solid hai; paisa aur schedule par saaf baat karne se rishta aur mazboot hoga.' : 'Dono ki style alag hai; saaf baat aur patience se achha balance banta hai.'}`
        : fact.summaryLine;

  const view: CoupleCompatibilityView = {
    memberId: member.id,
    memberName: member.name,
    userName:
      userProfile?.name?.trim() || (language === 'hi' ? 'आप' : language === 'hinglish' ? 'Aap' : 'You'),
    relation: member.relation,
    userMoonSign: userMoonLoc,
    userNakshatra: userNakLoc,
    partnerMoonSign: partnerMoonLoc,
    partnerNakshatra: partnerNakLoc,
    totalScore: fact.totalScore,
    maxScore: 36,
    summaryLine,
    kootas: fullReportUnlocked ? kootas : kootas.slice(0, 2),
    strengths: fullReportUnlocked ? strengths : strengths.slice(0, 1),
    watchPoints: fullReportUnlocked ? watchPoints : [],
    shared2027Windows: fullReportUnlocked ? shared2027Windows : [],
    fullReportUnlocked,
    coupleReportPriceInr: 499,
  };

  coupleCacheMemory.set(cacheKey, view);
  return view;
}

/**
 * Resolves either self ('self' or undefined), a single family member ('mem_...'),
 * or a couple ('couple:mem_...' or 'us_two') into chart(s) for Ask & Reports.
 */
export async function resolveForProfileTarget(params: {
  uid: string;
  forProfileId?: string | null;
  dateIst: string;
}): Promise<{
  mode: 'self' | 'member' | 'couple';
  profileId: string;
  profileName: string;
  member: FamilyMemberRecord | null;
  targetChartInput?: ChartInput;
  partnerChartInput?: ChartInput;
  coupleSummary?: string;
}> {
  const rawId = (params.forProfileId || 'self').trim();
  if (!rawId || rawId === 'self') {
    return {mode: 'self', profileId: 'self', profileName: 'You', member: null};
  }

  const members = await listActiveFamilyMembers(params.uid);

  if (rawId === 'us_two' || rawId.startsWith('couple:')) {
    const explicitId = rawId.startsWith('couple:') ? rawId.slice('couple:'.length).trim() : '';
    const member =
      (explicitId ? members.find((m) => m.id === explicitId) : null) ??
      members.find((m) => m.relation === 'partner') ??
      members[0] ??
      null;
    if (!member) {
      return {mode: 'self', profileId: 'self', profileName: 'You', member: null};
    }
    const partnerChartInput: ChartInput = {
      birthDate: member.birthDate,
      birthTime: member.timeConfidence === 'unknown' ? null : member.birthTime,
      timeConfidence: member.timeConfidence,
      lat: member.birthPlace.lat,
      lng: member.birthPlace.lng,
      asOfDate: params.dateIst,
    };
    let coupleSummary: string | undefined;
    try {
      const userChart = await resolveUserChart({uid: params.uid, dateIst: params.dateIst});
      if (userChart) {
        const partnerChart = computeMemberChart(member, params.dateIst);
        const comp = computeCompatibilityFact(userChart, partnerChart);
        coupleSummary = `${comp.summaryLine} (Partner: ${member.name}, relation: ${member.relation})`;
      }
    } catch {
      // non-blocking
    }
    return {
      mode: 'couple',
      profileId: `couple:${member.id}`,
      profileName: `You & ${member.name}`,
      member,
      partnerChartInput,
      coupleSummary,
    };
  }

  const member = members.find((m) => m.id === rawId) ?? null;
  if (!member) {
    return {mode: 'self', profileId: 'self', profileName: 'You', member: null};
  }
  const targetChartInput: ChartInput = {
    birthDate: member.birthDate,
    birthTime: member.timeConfidence === 'unknown' ? null : member.birthTime,
    timeConfidence: member.timeConfidence,
    lat: member.birthPlace.lat,
    lng: member.birthPlace.lng,
    asOfDate: params.dateIst,
  };
  return {
    mode: 'member',
    profileId: member.id,
    profileName: member.name,
    member,
    targetChartInput,
  };
}
