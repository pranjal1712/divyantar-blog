import {describe, expect, it} from 'vitest';
import {
  ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE,
  EVIDENCE_LIBRARY,
  MIN_DIVYANTAR_AGGREGATED_COHORT_N,
  findUnverifiedStatisticInStep,
  formatDivyantarAggregatedEvidence,
  getEvidenceFactById,
  matchSingleEvidenceFact,
  selectMatchingEvidenceFacts,
} from '../api/ask/evidenceLibrary.ts';
import {
  buildTemplatePracticalStep,
  validateAskPracticalPayload,
} from '../api/ask/service.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';

describe('Part 3 — Practical step evidence library, statistic validator, and wt_09 / wt_11 fixes', () => {
  it('has 40–60 real, publicly sourced facts across all 7 required domains with valid HTTPS URLs', () => {
    expect(EVIDENCE_LIBRARY.length).toBeGreaterThanOrEqual(40);
    expect(EVIDENCE_LIBRARY.length).toBeLessThanOrEqual(60);

    const domains = new Set(EVIDENCE_LIBRARY.map((f) => f.domain));
    expect(domains.has('job_search')).toBe(true);
    expect(domains.has('business')).toBe(true);
    expect(domains.has('money')).toBe(true);
    expect(domains.has('property')).toBe(true);
    expect(domains.has('relationships')).toBe(true);
    expect(domains.has('exams')).toBe(true);
    expect(domains.has('health')).toBe(true);

    const seenIds = new Set<string>();
    for (const fact of EVIDENCE_LIBRARY) {
      expect(seenIds.has(fact.id)).toBe(false);
      seenIds.add(fact.id);
      expect(fact.text.length).toBeGreaterThan(25);
      expect(fact.sourceName.trim().length).toBeGreaterThan(2);
      expect(fact.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('rejects any practical step containing an invented percentage, multiplier, or cohort claim', () => {
    const referralFact = getEvidenceFactById('job_referrals_linkedin');
    expect(referralFact).toBeTruthy();

    // Invented percentage not in allowedNumbers
    expect(
      findUnverifiedStatisticInStep(
        'Apply via referral because 78% of candidates get hired this way.',
        referralFact
      )
    ).toContain('unverified_percentage');

    // Invented "based on X people" claim
    expect(
      findUnverifiedStatisticInStep(
        'Based on 1,200 users, updating your CV on Tuesday works best.',
        null
      )
    ).toBe('unverified_cohort_claim');

    // Invented multiplier not in matched fact
    expect(
      findUnverifiedStatisticInStep(
        'Send two cold emails to become 9x more likely to hear back.',
        referralFact
      )
    ).toContain('unverified_multiplier');

    // validateAskPracticalPayload rejects invented stats & unknown evidenceId
    const badPct = validateAskPracticalPayload(
      {
        practicalStep: 'Message two alumni because 85% of hires come from referrals.',
        evidenceId: 'job_referrals_linkedin',
      },
      {}
    );
    expect(badPct.valid).toBe(false);
    expect(badPct.reason).toContain('unverified statistic');

    const badId = validateAskPracticalPayload(
      {
        practicalStep: 'Message two former colleagues for a warm referral this week.',
        evidenceId: 'made_up_fact_999',
      },
      {}
    );
    expect(badId.valid).toBe(false);
    expect(badId.reason).toContain('unknown evidenceId');

    // Clean step with valid evidenceId passes
    const good = validateAskPracticalPayload(
      {
        practicalStep: 'Message two former colleagues this week to ask for a warm referral to your target team.',
        evidenceId: 'job_referrals_linkedin',
      },
      {}
    );
    expect(good.valid).toBe(true);
    expect(good.evidenceId).toBe('job_referrals_linkedin');

    // Clean step with null evidenceId passes (shows no evidence line)
    const noEvidence = validateAskPracticalPayload(
      {
        practicalStep: 'Keep your evening quiet and write down one priority for tomorrow.',
        evidenceId: null,
      },
      {}
    );
    expect(noEvidence.valid).toBe(true);
    expect(noEvidence.evidenceId).toBeNull();
  });

  it('returns null from matchSingleEvidenceFact when no library fact fits', () => {
    const unrelated = matchSingleEvidenceFact({
      area: 'baby_name',
      question: 'What starting syllable suits our newborn?',
      practicalStep: 'Say your three shortlisted names aloud with your family.',
    });
    expect(unrelated).toBeNull();

    const jobMatch = selectMatchingEvidenceFacts({
      area: 'career_job',
      question: 'When is the best month to apply for jobs via referrals?',
    });
    expect(jobMatch.length).toBeGreaterThan(0);
    expect(jobMatch.some((f) => f.id === 'job_referrals_linkedin')).toBe(true);
  });

  it('keeps ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE OFF by default and enforces n >= 200', () => {
    expect(ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE).toBe(false);
    expect(MIN_DIVYANTAR_AGGREGATED_COHORT_N).toBe(200);

    // Flag OFF -> always null
    expect(
      formatDivyantarAggregatedEvidence({
        cohortId: 'referrals_q4',
        actionSummary: 'used warm referrals during a Good career window',
        outcomeSummary: 'an interview callback within 3 weeks',
        n: 340,
        pct: 64,
      })
    ).toBeNull();

    // Flag ON but n < 200 -> still null
    expect(
      formatDivyantarAggregatedEvidence(
        {
          cohortId: 'small_sample',
          actionSummary: 'tested a small cohort',
          outcomeSummary: 'a callback',
          n: 199,
          pct: 60,
        },
        true
      )
    ).toBeNull();

    // Flag ON and n >= 200 -> formats cleanly
    const formatted = formatDivyantarAggregatedEvidence(
      {
        cohortId: 'referrals_q4',
        actionSummary: 'sent warm referrals during a Good window',
        outcomeSummary: 'faster interview callbacks',
        n: 250,
        pct: 62,
      },
      true
    );
    expect(formatted?.text).toContain('Among Divyantar users who');
    expect(formatted?.text).toContain('n=250');
  });

  it('fixes wt_09 (debt relief timing) and wt_11 (best month to apply) template steps to be topic-specific', () => {
    const wt09Route = {
      ...routeAskReadingMethod({
        question: 'Karz se mukti kab milegi?',
        intent: 'general_area',
        pillar: 'artha',
      }),
      method: 'when_timing' as const,
      isTimingQuestion: true,
      lifeArea: 'loans_debt' as const,
    };
    const wt09Step = buildTemplatePracticalStep({
      route: wt09Route,
      pillar: 'artha',
      routedPayload: null,
      bestDaySlot: 'Wednesday, 11:00 AM',
      language: 'hinglish',
    });
    expect(wt09Step.toLowerCase()).not.toContain('talking points');
    expect(wt09Step.toLowerCase()).toMatch(/loan|interest|repayment|credit/);

    const wt11Route = {
      ...routeAskReadingMethod({
        question: 'When is the best month to apply for jobs?',
        intent: 'general_area',
        pillar: 'dharma',
      }),
      method: 'when_timing' as const,
      isTimingQuestion: true,
      lifeArea: 'career_job' as const,
    };
    const wt11Step = buildTemplatePracticalStep({
      route: wt11Route,
      pillar: 'dharma',
      routedPayload: null,
      bestDaySlot: 'Thursday, 10:00 AM',
      language: 'en',
    });
    expect(wt11Step.toLowerCase()).not.toContain('talking points');
    expect(wt11Step.toLowerCase()).toMatch(/resume|referral|role|colleague|alumni/);
  });

  it('handles non-JSON (HTML) server responses gracefully and never surfaces raw JSON parse errors in Ask UI', async () => {
    const {
      FRIENDLY_ASK_ERROR_MESSAGE,
      parseJsonResponseSafely,
      sanitizeUserFacingError,
    } = await import('../src/lib/api.ts');

    expect(FRIENDLY_ASK_ERROR_MESSAGE).toBe(
      "Couldn't read the stars just now — please try again."
    );

    expect(
      sanitizeUserFacingError(
        new SyntaxError(`Unexpected token '<', "<!doctype "... is not valid JSON`)
      )
    ).toBe(FRIENDLY_ASK_ERROR_MESSAGE);
    expect(sanitizeUserFacingError('Request failed (502) for /api/ask/question')).toBe(
      FRIENDLY_ASK_ERROR_MESSAGE
    );
    expect(sanitizeUserFacingError('<!doctype html><html><body>504 Gateway Timeout</body></html>')).toBe(
      FRIENDLY_ASK_ERROR_MESSAGE
    );

    const htmlRes = new Response('<!doctype html><html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: {'Content-Type': 'text/html'},
    });
    await expect(parseJsonResponseSafely(htmlRes)).rejects.toThrow(FRIENDLY_ASK_ERROR_MESSAGE);

    const html200Res = new Response('<!doctype html><html><body>App Shell</body></html>', {
      status: 200,
      headers: {'Content-Type': 'text/html'},
    });
    await expect(parseJsonResponseSafely(html200Res)).rejects.toThrow(FRIENDLY_ASK_ERROR_MESSAGE);
  });
});

