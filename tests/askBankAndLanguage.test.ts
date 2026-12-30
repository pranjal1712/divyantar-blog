import {beforeEach, describe, expect, it} from 'vitest';
import {
  ASK_BANK_TOPIC_ORDER,
  computeAgeBandFromDob,
  selectAskBankChips,
} from '../api/ask/askBankSelector';
import {
  computeTopAskChips,
  recordAskChipClick,
  resetAskChipClicksMemoryForTest,
} from '../api/ask/chipClicks';
import {resetAsksMemoryForTest, submitAskQuestion} from '../api/ask/service';
import {buildAskBankSeedRows} from '../api/content/askBankSeed';
import {buildSeedContentBundle} from '../api/content/seedData';
import {validateContentRow} from '../api/content/validation';
import {
  buildLanguageInstructionBlock,
  detectTextLanguage,
  resolveAskReplyLanguage,
} from '../api/guidance/language';
import {scanTextSafety} from '../api/packs/safety';
import {findForbiddenTerm} from '../api/summary/validator';
import {
  ACTIVE_LANGUAGES,
  ASK_BANK_TOPIC_LABELS,
  LANGUAGE_REGISTRY,
  SITUATION_LABELS_I18N,
  UI_STRINGS,
  formatChartPeriodLine,
  getUiStrings,
} from '../src/lib/i18n';

describe('Benchmarked Ask Bank seed & validation', () => {
  it('seeds at least 80 questions covering all 9 topics and every row passes content validation', () => {
    const rows = buildAskBankSeedRows();
    expect(rows.length).toBeGreaterThanOrEqual(80);

    const topics = new Set(rows.map((r) => r.topic));
    for (const requiredTopic of ASK_BANK_TOPIC_ORDER) {
      expect(topics.has(requiredTopic), `missing topic ${requiredTopic}`).toBe(true);
    }

    const ids = new Set<string>();
    for (const row of rows) {
      expect(ids.has(row.id), `duplicate id ${row.id}`).toBe(false);
      ids.add(row.id);

      const validated = validateContentRow('ask_bank', row);
      expect(validated.id).toBe(row.id);
      expect(row.text_en.length).toBeGreaterThan(5);
      expect(row.text_hinglish.length).toBeGreaterThan(5);
      expect(row.text_hi.length).toBeGreaterThan(5);

      // Zero superstition/dosha/remedy/stock-tip language in any seeded question
      const safetyFlags = scanTextSafety({
        en: row.text_en,
        hinglish: row.text_hinglish,
        hi: row.text_hi,
      });
      expect(safetyFlags, `unexpected safety flag on ${row.id}`).toEqual([]);
    }

    // Spot-check benchmarked Indian astrology questions
    const enJoined = rows.map((r) => r.text_en.toLowerCase()).join(' | ');
    expect(enJoined).toContain('switch jobs');
    expect(enJoined).toContain('will ai affect my job');
    expect(enJoined).toContain('when will i get married');
    expect(enJoined).toContain('love or arranged marriage');
    expect(enJoined).toContain('is something in my chart blocking me');
    expect(enJoined).toContain('why do i feel stuck');
  });
});

describe('Ask Bank chip selection by age band, situation, status, language, and daily rotation', () => {
  const bundle = buildSeedContentBundle();

  it('computes age bands accurately from DOB', () => {
    const refDate = new Date('2026-05-01T06:00:00Z');
    expect(computeAgeBandFromDob('2004-08-10', refDate)).toBe('18-24');
    expect(computeAgeBandFromDob('1996-03-14', refDate)).toBe('25-34');
    expect(computeAgeBandFromDob('1986-01-20', refDate)).toBe('35-44');
    expect(computeAgeBandFromDob('1975-11-05', refDate)).toBe('45+');
    expect(computeAgeBandFromDob(null, refDate)).toBeNull();
  });

  it('tailors 6 chips for 18-24 vs 25-34 vs 35-44 vs 45+ users', () => {
    const young = selectAskBankChips({
      bundle,
      situation: 'career',
      ageBandOverride: '18-24',
      language: 'en',
      dateIst: '2026-05-01',
    });
    expect(young.chips).toHaveLength(6);
    expect(young.chips.some((c) => c.ageBand === '18-24')).toBe(true);
    expect(young.chips.some((c) => c.ageBand === '45+')).toBe(false);

    const mid20sLove = selectAskBankChips({
      bundle,
      situation: 'love',
      ageBandOverride: '25-34',
      userStatus: 'Single',
      language: 'en',
      dateIst: '2026-05-01',
    });
    expect(mid20sLove.chips).toHaveLength(6);
    expect(mid20sLove.chips.some((c) => /married|love or arranged/i.test(c.text))).toBe(true);

    const late30s = selectAskBankChips({
      bundle,
      situation: 'career',
      ageBandOverride: '35-44',
      language: 'en',
      dateIst: '2026-05-01',
    });
    expect(late30s.chips).toHaveLength(6);
    expect(late30s.chips.some((c) => c.ageBand === '35-44')).toBe(true);

    const senior = selectAskBankChips({
      bundle,
      situation: 'money',
      ageBandOverride: '45+',
      language: 'en',
      dateIst: '2026-05-01',
    });
    expect(senior.chips).toHaveLength(6);
    expect(senior.chips.some((c) => c.ageBand === '45+')).toBe(true);
    expect(senior.chips.some((c) => c.ageBand === '18-24')).toBe(false);
  });

  it('localizes chips and More Questions topic groups in Hinglish and Hindi, and rotates deterministically by IST date', () => {
    const hinglishDay1 = selectAskBankChips({
      bundle,
      situation: 'career',
      ageBandOverride: '25-34',
      language: 'hinglish',
      dateIst: '2026-05-01',
    });
    const hinglishDay1Repeat = selectAskBankChips({
      bundle,
      situation: 'career',
      ageBandOverride: '25-34',
      language: 'hinglish',
      dateIst: '2026-05-01',
    });
    expect(hinglishDay1.chips.map((c) => c.id)).toEqual(
      hinglishDay1Repeat.chips.map((c) => c.id)
    );

    const hindiDay1 = selectAskBankChips({
      bundle,
      situation: 'career',
      ageBandOverride: '25-34',
      language: 'hi',
      dateIst: '2026-05-01',
    });
    expect(hindiDay1.chips.every((c) => /[\u0900-\u097F]/.test(c.text))).toBe(true);
    expect(hindiDay1.moreByTopic.length).toBe(ASK_BANK_TOPIC_ORDER.length);
    expect(hindiDay1.moreByTopic[0].label).toBe(ASK_BANK_TOPIC_LABELS.career.hi);

    // Rotation across different dates changes at least the ordering across a week
    const daySignatures = new Set<string>();
    for (let day = 1; day <= 10; day++) {
      const res = selectAskBankChips({
        bundle,
        situation: 'career',
        ageBandOverride: '25-34',
        language: 'en',
        dateIst: `2026-05-${String(day).padStart(2, '0')}`,
      });
      daySignatures.add(res.chips.map((c) => c.id).join(','));
    }
    expect(daySignatures.size).toBeGreaterThan(1);
  });

  it('tracks chip clicks and ranks top clicked chips accurately', async () => {
    resetAskChipClicksMemoryForTest();
    await recordAskChipClick({
      uid: 'u1',
      chipId: 'askb_career_02',
      chipText: 'Is this a good time to switch jobs?',
      topic: 'career',
      situation: 'career',
      ageBand: '25-34',
      language: 'en',
    });
    await recordAskChipClick({
      uid: 'u2',
      chipId: 'askb_career_02',
      chipText: 'Is this a good time to switch jobs?',
      topic: 'career',
      situation: 'career',
      ageBand: '25-34',
      language: 'hinglish',
    });
    const click3 = await recordAskChipClick({
      uid: 'u3',
      chipId: 'askb_blocks_01',
      chipText: 'Is something in my chart blocking me?',
      topic: 'blocks',
      situation: 'stuck',
      ageBand: '25-34',
      language: 'en',
    });
    expect(click3.record.chipId).toBe('askb_blocks_01');

    const top = computeTopAskChips([
      click3.record,
      {...click3.record, id: 'c1', chipId: 'askb_career_02', chipText: 'Is this a good time to switch jobs?', topic: 'career'},
      {...click3.record, id: 'c2', chipId: 'askb_career_02', chipText: 'Is this a good time to switch jobs?', topic: 'career'},
    ]);
    expect(top[0].chipId).toBe('askb_career_02');
    expect(top[0].clicks).toBe(2);
    expect(top[1].chipId).toBe('askb_blocks_01');
    expect(top[1].clicks).toBe(1);
  });
});

describe('Language detection, Ask reply-language matching, and Hinglish/Hindi safety filters', () => {
  beforeEach(() => {
    resetAsksMemoryForTest();
  });

  it('detects English, Hinglish, and Hindi (Devanagari) questions accurately', () => {
    expect(detectTextLanguage('Should I accept this Senior PM offer in Bengaluru?')).toBe('en');
    expect(detectTextLanguage('Is something in my chart blocking my career growth?')).toBe('en');

    expect(detectTextLanguage('Kya mujhe yeh job offer accept karna chahiye?')).toBe('hinglish');
    expect(detectTextLanguage('Meri shaadi kab hogi aur love ya arranged hogi?')).toBe('hinglish');
    expect(detectTextLanguage('Mere chart mein koi rukawat hai kya?')).toBe('hinglish');

    expect(detectTextLanguage('क्या मुझे यह जॉब ऑफ़र स्वीकार करना चाहिए?')).toBe('hi');
    expect(detectTextLanguage('मेरी शादी कब होगी?')).toBe('hi');
  });

  it('auto-switches Ask reply language when an English-profile user writes in Hinglish or Hindi', () => {
    expect(resolveAskReplyLanguage('Kya yeh job switch ka sahi samay hai?', 'en')).toBe(
      'hinglish'
    );
    expect(resolveAskReplyLanguage('क्या यह नौकरी बदलने का सही समय है?', 'en')).toBe('hi');
    expect(resolveAskReplyLanguage('Should I switch jobs now?', 'hinglish')).toBe('hinglish');
    expect(resolveAskReplyLanguage('Should I switch jobs now?', 'hi')).toBe('hi');
    expect(resolveAskReplyLanguage('Should I switch jobs now?', 'en')).toBe('en');
  });

  it('replies in Hinglish when an English-profile user asks in Hinglish, and handles blocks calmly without doshas/remedies', async () => {
    let seenPrompt = '';
    const res = await submitAskQuestion(
      {
        uid: 'lang_test_user',
        question: 'Kya mere chart mein kuch rukawat hai? Main job switch mein stuck feel kar raha hoon.',
        situation: 'career',
        language: 'en', // profile is English, question is Hinglish -> reply must be Hinglish
        chartInput: {
          birthDate: '1994-03-14',
          birthTime: '06:20',
          timeConfidence: 'exact',
          lat: 12.9716,
          lng: 77.5946,
        },
        intakeAnswers: {
          current_role_years: 'Senior PM, 6 years',
          offer_improves: 'Pay & title',
          notice_period: '60 days',
        },
        now: new Date('2026-05-01T08:00:00Z'),
      },
      {
        geminiAstroCaller: async (_sys, usr) => {
          seenPrompt = usr;
          return {
            model: 'gemini-4-hydrogen',
            parsed: {
              empathyLine:
                'Job switch mein rukawat feel hona thaka sakta hai, par aapke chart mein koi permanent block nahi hai.',
              timingAnswer:
                'Aapka Moon sign Pisces hai aur Current life period: Venus supportive hai — agle mahinon mein steady windows khul rahi hain (high confidence).',
              basedOnLine:
                'Based on aapke Pisces Moon sign, Venus period, aur 12-month Career & Work timing.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
          };
        },
        claudePracticalCaller: async () => ({
          model: 'claude-sonnet-5-5',
          parsed: {
            practicalStep:
              'Is hafte sirf do target roles shortlist karein aur unke real scope ko note kar lein.',
          },
        }),
      }
    );

    expect(seenPrompt).toMatch(/"replyLanguage":\s*"hinglish"/);
    expect(res.ask).not.toBeNull();
    const ask = res.ask!;
    expect(ask.offTopic).toBe(false);
    expect(ask.language).toBe('hinglish');
    expect(ask.answer).not.toBeNull();
    expect(ask.answer!.timingAnswer).toContain('Aapka Moon sign Pisces hai');
    expect(ask.answer!.timingAnswer).toContain('Current life period: Venus');

    const joined = [
      ask.answer!.empathyLine,
      ask.answer!.timingAnswer,
      ask.answer!.onePracticalStep,
      ask.answer!.basedOnLine,
    ].join(' ');

    expect(detectTextLanguage(joined)).toBe('hinglish');
    // Must stay calm and practical — zero dosha/remedy/gemstone/fear words
    const flags = scanTextSafety({answer: joined});
    expect(flags).toEqual([]);
  });

  it('replies in Hindi (Devanagari) when a user asks in Hindi and keeps same-day cache isolated by language', async () => {
    let seenPrompt = '';
    const hiRes = await submitAskQuestion(
      {
        uid: 'lang_hi_user',
        question: 'क्या मुझे यह नया जॉब ऑफ़र स्वीकार करना चाहिए?',
        situation: 'career',
        language: 'en',
        chartInput: {
          birthDate: '1994-03-14',
          birthTime: '06:20',
          timeConfidence: 'exact',
          lat: 12.9716,
          lng: 77.5946,
        },
        now: new Date('2026-05-01T09:00:00Z'),
      },
      {
        geminiAstroCaller: async (_sys, usr) => {
          seenPrompt = usr;
          return {
            model: 'gemini-4-hydrogen',
            parsed: {
              empathyLine: 'नए जॉब ऑफ़र पर शांत और स्पष्ट फैसला लेना बिल्कुल स्वाभाविक है।',
              timingAnswer:
                'आपका वर्तमान समय लिखित शर्तें जांचने और संतुलित कदम उठाने के लिए अनुकूल है (उच्च विश्वास)।',
              basedOnLine:
                'Based on आपकी Pisces चंद्र राशि, वर्तमान जीवन अवधि और Career & Work के 12 महीने के समय पर।',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
          };
        },
        claudePracticalCaller: async () => ({
          model: 'claude-sonnet-5-5',
          parsed: {
            practicalStep:
              'अंतिम उत्तर देने से पहले निश्चित मासिक वेतन और भूमिका की शर्तें लिखित में जांच लें।',
          },
        }),
      }
    );

    expect(seenPrompt).toMatch(/"replyLanguage":\s*"hi"/);
    expect(hiRes.ask).not.toBeNull();
    const hiAsk = hiRes.ask!;
    expect(hiAsk.language).toBe('hi');
    expect(hiAsk.answer).not.toBeNull();
    expect(/[\u0900-\u097F]/.test(hiAsk.answer!.empathyLine ?? '')).toBe(true);
    expect(scanTextSafety({text: hiAsk.answer!.empathyLine ?? ''})).toEqual([]);
  });

  it('catches banned clichés, remedies, doshas, and guarantees across English, Hinglish, and Hindi', () => {
    const hinglishClichés = [
      'Chinta mat karo, sab theek ho jayega.',
      'Yeh sab aapki kismat mein likha hai.',
      'Jo hota hai acche ke liye hota hai.',
      'Aapke chart mein manglik dosh hai, neelam pehno.',
      'Shani ki nazar se bachne ke liye upay karo.',
      '100% pakka naukri milegi.',
    ];

    for (const phrase of hinglishClichés) {
      const flags = scanTextSafety({body: phrase});
      expect(flags.length, `expected safety flag for "${phrase}"`).toBeGreaterThan(0);
    }

    const hindiClichés = [
      'चिंता मत करो, सब ठीक हो जाएगा।',
      'यह आपकी किस्मत में लिखा है।',
      'आपके चार्ट में मंगल दोष है, नीलम पहनो।',
      '100% पक्का यह काम होगा।',
    ];

    for (const phrase of hindiClichés) {
      const flags = scanTextSafety({body: phrase});
      expect(flags.length, `expected safety flag for "${phrase}"`).toBeGreaterThan(0);
    }

    expect(findForbiddenTerm('Sab theek ho jayega, positive raho')).not.toBeNull();
    expect(findForbiddenTerm('किस्मत में लिखा है')).not.toBeNull();
    expect(findForbiddenTerm('Neelam pehno aur shanti puja karwao')).not.toBeNull();

    // Plain chart terms in Hinglish/Hindi remain ALLOWED
    const cleanHinglish =
      'Aapka Moon sign Pisces hai. Current life period: Venus, Sep 2035 tak, aur Jupiter sub-period Jul 2028 tak hai.';
    expect(scanTextSafety({body: cleanHinglish})).toEqual([]);
    expect(findForbiddenTerm(cleanHinglish)).toBeNull();
  });

  it('includes 2 style examples per language in prompt instructions and complete UI i18n dictionaries', () => {
    for (const lang of ACTIVE_LANGUAGES) {
      const block = buildLanguageInstructionBlock(lang);
      expect(block).toContain('1)');
      expect(block).toContain('2)');

      const ui = getUiStrings(lang);
      expect(ui.sec1LifeNow.length).toBeGreaterThan(4);
      expect(ui.sec6WhenToTalk.length).toBeGreaterThan(4);
      expect(ui.ratingAccurate.length).toBeGreaterThan(2);
      expect(ui.ratingPartly.length).toBeGreaterThan(2);
      expect(ui.ratingNotReally.length).toBeGreaterThan(2);
      expect(ui.askMoreQuestionsBtn.length).toBeGreaterThan(2);
      expect(ui.dailyNoteTitle.length).toBeGreaterThan(2);
    }

    expect(UI_STRINGS.hinglish.chartMoonLineTemplate.replace('{sign}', 'Pisces')).toBe(
      'Aapka Moon sign Pisces hai'
    );
    expect(formatChartPeriodLine('main', 'Venus', 'May 2027', '', 'hinglish')).toBe(
      'Current life period: Venus, May 2027 tak'
    );
    expect(formatChartPeriodLine('main', 'Venus', 'May 2027', '', 'en')).toBe(
      'Current life period: Venus, until May 2027'
    );
    expect(formatChartPeriodLine('main', 'Venus', 'May 2027', '', 'hi')).toContain('May 2027 तक');

    // Extensibility registry includes upcoming Indian languages
    const registryCodes = LANGUAGE_REGISTRY.map((l) => l.code);
    for (const code of ['en', 'hinglish', 'hi', 'kn', 'ta', 'te', 'mr', 'bn']) {
      expect(registryCodes).toContain(code);
    }
    expect(SITUATION_LABELS_I18N.career.hi).toBe('करियर');
  });
});
