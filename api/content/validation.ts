import type {
  AiPricingRow,
  AnyContentRow,
  AskBankAgeBand,
  AskBankRow,
  AskBankTopic,
  AskChipRow,
  ContentCollectionName,
  ContentStatus,
  ContextQuestionRow,
  DailyNoteRow,
  FitLineRow,
  GuideExampleRow,
  GuideExampleTopic,
  GuideVoiceRow,
  IntakeQuestionRow,
  PillarContentRow,
  PlaybookRow,
  PricingPlanRow,
  RatingArea,
  RatingsRuleRow,
  SituationRow,
  SupportShelfRow,
  TarotArcana,
  TarotRow,
  WaTemplateRow,
} from '../../src/types/content.ts';
import type {PillarKey, SeasonWindowStrength} from '../../src/types/compass.ts';
import type {RangeKey, SituationKey} from '../../src/types/divtara.ts';
import type {WaTriggerKey} from '../../src/types/ops.ts';
import type {
  PricingBillingCycle,
  PricingPlacementKey,
  PricingPlanKey,
} from '../../src/types/pricing.ts';

const VALID_ASK_BANK_AGE_BANDS = new Set<AskBankAgeBand>([
  '18-24',
  '25-34',
  '35-44',
  '45+',
  'all',
]);

const VALID_ASK_BANK_TOPICS = new Set<AskBankTopic>([
  'career',
  'marriage_love',
  'blocks',
  'timing',
  'money',
  'study',
  'family_children',
  'move',
  'health_general',
]);

const VALID_GUIDE_TOPICS = new Set<GuideExampleTopic>([
  'career',
  'money',
  'relationship',
  'family',
  'study',
  'move',
]);

const VALID_STATUSES = new Set<ContentStatus>(['DRAFT', 'ACTIVE', 'INACTIVE']);
const VALID_SITUATIONS = new Set<SituationKey>([
  'career',
  'love',
  'money',
  'family',
  'decision',
  'stuck',
]);
const VALID_AREAS = new Set<RatingArea>(['career', 'love', 'money', 'energy']);
const VALID_PILLARS = new Set<PillarKey>(['dharma', 'artha', 'kama', 'moksha', 'swasthya']);
const VALID_WINDOW_STRENGTHS = new Set<SeasonWindowStrength | 'all'>([
  'supportive',
  'steady',
  'lower-energy',
  'all',
]);
const VALID_RANGES = new Set<RangeKey>(['today', 'week', 'month']);
const VALID_ARCANA = new Set<TarotArcana>(['major', 'wands', 'cups', 'swords', 'pentacles']);
const VALID_WA_TRIGGERS = new Set<WaTriggerKey>([
  'plan_released',
  'call_scheduled',
  'call_reminder',
  'next_step_saved',
  'checkin_day_7',
  'checkin_day_30',
]);
const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function reqStr(obj: Record<string, unknown>, field: string, maxLen: number): string {
  const val = typeof obj[field] === 'string' ? obj[field].trim() : '';
  if (!val) throw new Error(`${field} is required.`);
  if (val.length > maxLen) throw new Error(`${field} must be at most ${maxLen} characters.`);
  return val;
}

function optStr(obj: Record<string, unknown>, field: string, maxLen: number): string | undefined {
  if (obj[field] === undefined || obj[field] === null || obj[field] === '') return undefined;
  if (typeof obj[field] !== 'string') throw new Error(`${field} must be a string.`);
  const trimmed = obj[field].trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) throw new Error(`${field} must be at most ${maxLen} characters.`);
  return trimmed;
}

function reqSituation(obj: Record<string, unknown>, field = 'situation'): SituationKey {
  const val = typeof obj[field] === 'string' ? obj[field].trim() : '';
  if (!VALID_SITUATIONS.has(val as SituationKey)) {
    throw new Error(`${field} must be one of: career, love, money, family, decision, stuck.`);
  }
  return val as SituationKey;
}

function reqStatus(obj: Record<string, unknown>): ContentStatus {
  const val = typeof obj.status === 'string' ? obj.status.trim().toUpperCase() : 'DRAFT';
  if (!VALID_STATUSES.has(val as ContentStatus)) {
    throw new Error('status must be DRAFT, ACTIVE, or INACTIVE.');
  }
  return val as ContentStatus;
}

function reqId(obj: Record<string, unknown>, fallbackPrefix: string): string {
  const raw = typeof obj.id === 'string' ? obj.id.trim() : '';
  const id = raw || `${fallbackPrefix}_${Date.now().toString(36)}`;
  if (!ID_RE.test(id)) {
    throw new Error('id must contain only letters, numbers, underscores, or hyphens (max 128).');
  }
  return id;
}

export function validateContentRow(
  collection: ContentCollectionName,
  raw: unknown
): AnyContentRow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Row payload must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const status = reqStatus(obj);
  const updatedAt = new Date().toISOString();

  switch (collection) {
    case 'situations': {
      const key = reqSituation(obj, 'key');
      const id = typeof obj.id === 'string' && obj.id.trim() ? reqId(obj, key) : key;
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 99) {
        throw new Error('sort_order must be an integer between 0 and 99.');
      }
      const row: SituationRow = {
        id,
        key,
        label: reqStr(obj, 'label', 60),
        icon: reqStr(obj, 'icon', 30),
        headline_default: reqStr(obj, 'headline_default', 160),
        win: reqStr(obj, 'win', 120),
        decision_question: reqStr(obj, 'decision_question', 180),
        call_note: reqStr(obj, 'call_note', 220),
        lean_left: reqStr(obj, 'lean_left', 40),
        lean_right: reqStr(obj, 'lean_right', 40),
        coach_type: reqStr(obj, 'coach_type', 60),
        practice: reqStr(obj, 'practice', 140),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'pillars': {
      const rawKey = typeof obj.key === 'string' ? obj.key.trim().toLowerCase() : '';
      if (!VALID_PILLARS.has(rawKey as PillarKey)) {
        throw new Error('key must be one of: dharma, artha, kama, moksha, swasthya.');
      }
      const key = rawKey as PillarKey;
      const id = typeof obj.id === 'string' && obj.id.trim() ? reqId(obj, key) : key;
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 99) {
        throw new Error('sort_order must be an integer between 0 and 99.');
      }
      const row: PillarContentRow = {
        id,
        key,
        name_en: reqStr(obj, 'name_en', 60),
        name_hinglish: reqStr(obj, 'name_hinglish', 80),
        name_hi: reqStr(obj, 'name_hi', 80),
        subtitle_en: reqStr(obj, 'subtitle_en', 120),
        subtitle_hinglish: reqStr(obj, 'subtitle_hinglish', 120),
        subtitle_hi: reqStr(obj, 'subtitle_hi', 120),
        description_en: reqStr(obj, 'description_en', 260),
        description_hinglish: reqStr(obj, 'description_hinglish', 260),
        description_hi: reqStr(obj, 'description_hi', 260),
        icon: reqStr(obj, 'icon', 30),
        color: reqStr(obj, 'color', 24),
        accentBg: reqStr(obj, 'accentBg', 24),
        ...(obj.isFoundation ? {isFoundation: true} : {}),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'support_shelf': {
      const rawPillar = typeof obj.pillar === 'string' ? obj.pillar.trim().toLowerCase() : '';
      if (!VALID_PILLARS.has(rawPillar as PillarKey)) {
        throw new Error('pillar must be one of: dharma, artha, kama, moksha, swasthya.');
      }
      const rawStrength =
        typeof obj.window_strength === 'string' ? obj.window_strength.trim().toLowerCase() : 'all';
      if (!VALID_WINDOW_STRENGTHS.has(rawStrength as SeasonWindowStrength | 'all')) {
        throw new Error('window_strength must be supportive, steady, lower-energy, or all.');
      }
      const url = reqStr(obj, 'url', 300);
      if (!/^https:\/\/[^\s]+$/i.test(url)) {
        throw new Error('url must be a valid https:// link.');
      }
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 99) {
        throw new Error('sort_order must be an integer between 0 and 99.');
      }
      const row: SupportShelfRow = {
        id: reqId(obj, `shelf_${rawPillar}`),
        pillar: rawPillar as PillarKey,
        window_strength: rawStrength as SeasonWindowStrength | 'all',
        title_en: reqStr(obj, 'title_en', 100),
        title_hinglish: reqStr(obj, 'title_hinglish', 100),
        title_hi: reqStr(obj, 'title_hi', 100),
        description_en: reqStr(obj, 'description_en', 240),
        description_hinglish: reqStr(obj, 'description_hinglish', 240),
        description_hi: reqStr(obj, 'description_hi', 240),
        format: reqStr(obj, 'format', 40),
        duration: reqStr(obj, 'duration', 40),
        url,
        cta_label: reqStr(obj, 'cta_label', 40),
        why_template: reqStr(obj, 'why_template', 220),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'context_questions': {
      const situation = reqSituation(obj);
      const qIdx = Number(obj.question_index);
      if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx > 5) {
        throw new Error('question_index must be an integer between 0 and 5.');
      }
      if (!Array.isArray(obj.options) || obj.options.length < 2 || obj.options.length > 8) {
        throw new Error('options must be an array of 2 to 8 {label, chip} entries.');
      }
      const options = obj.options.map((o, i) => {
        if (!o || typeof o !== 'object') {
          throw new Error(`options[${i}] must be an object.`);
        }
        const rec = o as Record<string, unknown>;
        const label = reqStr(rec, 'label', 60);
        const chip = typeof rec.chip === 'string' && rec.chip.trim() ? rec.chip.trim().slice(0, 60) : label;
        return {label, chip};
      });
      const defaultOpt = Number(obj.default_option ?? 0);
      if (!Number.isInteger(defaultOpt) || defaultOpt < 0 || defaultOpt >= options.length) {
        throw new Error('default_option must be a valid option index.');
      }
      const row: ContextQuestionRow = {
        id: reqId(obj, `${situation}_q${qIdx}`),
        situation,
        question_index: qIdx,
        label: reqStr(obj, 'label', 100),
        options,
        default_option: defaultOpt,
        status,
        updatedAt,
      };
      return row;
    }

    case 'playbooks': {
      const situation = reqSituation(obj);
      const row: PlaybookRow = {
        id: reqId(obj, `pb_${situation}`),
        situation,
        stage: reqStr(obj, 'stage', 60),
        step_1: reqStr(obj, 'step_1', 180),
        due_1: reqStr(obj, 'due_1', 60),
        step_2: reqStr(obj, 'step_2', 180),
        due_2: reqStr(obj, 'due_2', 60),
        step_3: reqStr(obj, 'step_3', 180),
        due_3: reqStr(obj, 'due_3', 60),
        coach_type: reqStr(obj, 'coach_type', 60),
        practice: reqStr(obj, 'practice', 140),
        status,
        updatedAt,
      };
      return row;
    }

    case 'daily_notes': {
      const situation = reqSituation(obj);
      const row: DailyNoteRow = {
        id: reqId(obj, `dn_${situation}`),
        situation,
        line: reqStr(obj, 'line', 140),
        insight: reqStr(obj, 'insight', 320),
        action: reqStr(obj, 'action', 200),
        low_energy_action: reqStr(obj, 'low_energy_action', 200),
        good_hour_label: reqStr(obj, 'good_hour_label', 120),
        ...(optStr(obj, 'hour_window', 40) ? {hour_window: optStr(obj, 'hour_window', 40)} : {}),
        status,
        updatedAt,
      };
      return row;
    }

    case 'ratings_rules': {
      const area = typeof obj.area === 'string' ? obj.area.trim().toLowerCase() : '';
      if (!VALID_AREAS.has(area as RatingArea)) {
        throw new Error('area must be one of: career, love, money, energy.');
      }
      const rating = Number(obj.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new Error('rating must be an integer between 1 and 5.');
      }
      const rawRange = typeof obj.range === 'string' ? obj.range.trim().toLowerCase() : 'today';
      const range = VALID_RANGES.has(rawRange as RangeKey) ? (rawRange as RangeKey) : 'today';
      const row: RatingsRuleRow = {
        id: reqId(obj, `rr_${area}`),
        area: area as RatingArea,
        transit_condition: reqStr(obj, 'transit_condition', 80),
        rating,
        line: reqStr(obj, 'line', 140),
        range,
        status,
        updatedAt,
      };
      return row;
    }

    case 'tarot': {
      const rawArcana = typeof obj.arcana === 'string' ? obj.arcana.trim().toLowerCase() : undefined;
      if (rawArcana && !VALID_ARCANA.has(rawArcana as TarotArcana)) {
        throw new Error('arcana must be major, wands, cups, swords, or pentacles.');
      }
      const num = obj.number !== undefined && obj.number !== null ? Number(obj.number) : undefined;
      if (num !== undefined && (!Number.isInteger(num) || num < 0 || num > 100)) {
        throw new Error('number must be an integer between 0 and 100.');
      }
      const row: TarotRow = {
        id: reqId(obj, 'tarot'),
        card: reqStr(obj, 'card', 80),
        reflection: reqStr(obj, 'reflection', 220),
        ...(rawArcana ? {arcana: rawArcana as TarotArcana} : {}),
        ...(num !== undefined ? {number: num} : {}),
        status,
        updatedAt,
      };
      return row;
    }

    case 'ask_chips': {
      const situation = reqSituation(obj);
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 99) {
        throw new Error('sort_order must be an integer between 0 and 99.');
      }
      const row: AskChipRow = {
        id: reqId(obj, `ask_${situation}`),
        situation,
        question: reqStr(obj, 'question', 120),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'ask_bank': {
      const rawSit = typeof obj.situation === 'string' ? obj.situation.trim() : '';
      const situation: SituationKey | 'all' =
        rawSit === 'all' ? 'all' : reqSituation(obj, 'situation');
      const rawTopic = typeof obj.topic === 'string' ? obj.topic.trim().toLowerCase() : 'career';
      if (!VALID_ASK_BANK_TOPICS.has(rawTopic as AskBankTopic)) {
        throw new Error(
          'topic must be one of: career, marriage_love, blocks, timing, money, study, family_children, move, health_general.'
        );
      }
      const rawAge = typeof obj.ageBand === 'string' ? obj.ageBand.trim() : 'all';
      if (!VALID_ASK_BANK_AGE_BANDS.has(rawAge as AskBankAgeBand)) {
        throw new Error('ageBand must be one of: 18-24, 25-34, 35-44, 45+, all.');
      }
      const weight = Number(obj.weight ?? 80);
      if (!Number.isInteger(weight) || weight < 1 || weight > 100) {
        throw new Error('weight must be an integer between 1 and 100.');
      }
      const userStage = optStr(obj, 'user_stage', 60);
      const row: AskBankRow = {
        id: reqId(obj, `askb_${rawTopic}`),
        text_en: reqStr(obj, 'text_en', 180),
        text_hinglish: reqStr(obj, 'text_hinglish', 180),
        text_hi: reqStr(obj, 'text_hi', 180),
        situation,
        topic: rawTopic as AskBankTopic,
        ageBand: rawAge as AskBankAgeBand,
        weight,
        ...(userStage ? {user_stage: userStage} : {}),
        status,
        updatedAt,
      };
      return row;
    }

    case 'fit_lines': {
      const situation = reqSituation(obj);
      const subStatus = optStr(obj, 'sub_status', 60);
      const row: FitLineRow = {
        id: reqId(obj, `fit_${situation}`),
        situation,
        user_status: reqStr(obj, 'user_status', 60),
        ...(subStatus ? {sub_status: subStatus} : {}),
        line: reqStr(obj, 'line', 320),
        status,
        updatedAt,
      };
      return row;
    }

    case 'waTemplates': {
      const trigger = typeof obj.trigger === 'string' ? obj.trigger.trim() : '';
      if (!VALID_WA_TRIGGERS.has(trigger as WaTriggerKey)) {
        throw new Error(
          'trigger must be one of: plan_released, call_scheduled, call_reminder, next_step_saved, checkin_day_7, checkin_day_30.'
        );
      }
      const bodyHinglish = optStr(obj, 'body_hinglish', 600);
      const bodyHi = optStr(obj, 'body_hi', 600);
      const row: WaTemplateRow = {
        id: reqId(obj, `wa_${trigger}`),
        trigger: trigger as WaTriggerKey,
        label: reqStr(obj, 'label', 80),
        body: reqStr(obj, 'body', 600),
        ...(bodyHinglish ? {body_hinglish: bodyHinglish} : {}),
        ...(bodyHi ? {body_hi: bodyHi} : {}),
        status,
        updatedAt,
      };
      return row;
    }

    case 'intake_questions': {
      const rawSit = typeof obj.situation === 'string' ? obj.situation.trim() : '';
      const situation: SituationKey | 'all' =
        rawSit === 'all' ? 'all' : reqSituation(obj, 'situation');
      const fieldKey = reqStr(obj, 'field_key', 40);
      if (!/^[a-z0-9_]{1,40}$/.test(fieldKey)) {
        throw new Error('field_key must use lowercase letters, numbers, or underscores (max 40).');
      }
      const inputType = obj.input_type === 'chips' ? 'chips' : 'text';
      let options: string[] | undefined;
      if (inputType === 'chips') {
        if (!Array.isArray(obj.options) || obj.options.length < 2 || obj.options.length > 8) {
          throw new Error('chips intake questions require 2 to 8 option strings.');
        }
        options = obj.options.map((item, idx) => {
          const text = typeof item === 'string' ? item.trim() : '';
          if (!text || text.length > 40) {
            throw new Error(`options[${idx}] must be a non-empty string up to 40 characters.`);
          }
          return text;
        });
      }
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 199) {
        throw new Error('sort_order must be an integer between 0 and 199.');
      }
      const placeholder = optStr(obj, 'placeholder', 120);
      const row: IntakeQuestionRow = {
        id: reqId(obj, `intake_${situation}_${fieldKey}`),
        situation,
        field_key: fieldKey,
        label: reqStr(obj, 'label', 120),
        input_type: inputType,
        ...(options ? {options} : {}),
        ...(placeholder ? {placeholder} : {}),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'guide_voice': {
      const sectionKey = reqStr(obj, 'section_key', 40);
      if (!/^[a-z0-9_]{1,40}$/.test(sectionKey)) {
        throw new Error('section_key must use lowercase letters, numbers, or underscores.');
      }
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 99) {
        throw new Error('sort_order must be an integer between 0 and 99.');
      }
      const row: GuideVoiceRow = {
        id: reqId(obj, `gv_${sectionKey}`),
        section_key: sectionKey,
        label: reqStr(obj, 'label', 80),
        body: reqStr(obj, 'body', 1200),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }

    case 'guide_examples': {
      const situation = reqSituation(obj);
      const topic = typeof obj.topic === 'string' ? obj.topic.trim().toLowerCase() : '';
      if (!VALID_GUIDE_TOPICS.has(topic as GuideExampleTopic)) {
        throw new Error('topic must be one of: career, money, relationship, family, study, move.');
      }
      const source = obj.source === 'learning_loop' ? 'learning_loop' : 'seeded';
      const row: GuideExampleRow = {
        id: reqId(obj, `gex_${topic}`),
        situation,
        topic: topic as GuideExampleTopic,
        title: reqStr(obj, 'title', 140),
        intake_summary: reqStr(obj, 'intake_summary', 600),
        chart_timing_note: reqStr(obj, 'chart_timing_note', 400),
        example_output: reqStr(obj, 'example_output', 3600),
        source,
        status,
        updatedAt,
      };
      return row;
    }

    case 'ai_pricing': {
      const inputInr = Number(obj.input_inr_per_1m);
      if (!Number.isFinite(inputInr) || inputInr < 0 || inputInr > 50000) {
        throw new Error('input_inr_per_1m must be a number between 0 and 50000.');
      }
      const outputInr = Number(obj.output_inr_per_1m);
      if (!Number.isFinite(outputInr) || outputInr < 0 || outputInr > 100000) {
        throw new Error('output_inr_per_1m must be a number between 0 and 100000.');
      }
      const row: AiPricingRow = {
        id: reqId(obj, 'price'),
        model: reqStr(obj, 'model', 80),
        label: reqStr(obj, 'label', 120),
        input_inr_per_1m: Math.round(inputInr * 100) / 100,
        output_inr_per_1m: Math.round(outputInr * 100) / 100,
        status,
        updatedAt,
      };
      return row;
    }

    case 'pricing': {
      const VALID_PLANS = new Set<PricingPlanKey>(['disha_plus', 'guide_plan', 'guide_call']);
      const VALID_CYCLES = new Set<PricingBillingCycle>(['month', 'one_time', 'per_call']);
      const VALID_PLACEMENTS = new Set<PricingPlacementKey>([
        'ask_quota_3',
        'disha_week_2',
        'detailed_report',
        'guide_call',
      ]);
      const planKey = typeof obj.planKey === 'string' ? obj.planKey.trim() : '';
      if (!VALID_PLANS.has(planKey as PricingPlanKey)) {
        throw new Error('planKey must be disha_plus, guide_plan, or guide_call.');
      }
      const billingCycle = typeof obj.billingCycle === 'string' ? obj.billingCycle.trim() : 'month';
      if (!VALID_CYCLES.has(billingCycle as PricingBillingCycle)) {
        throw new Error('billingCycle must be month, one_time, or per_call.');
      }
      const priceInr = Number(obj.priceInr);
      if (!Number.isFinite(priceInr) || priceInr < 0 || priceInr > 100000) {
        throw new Error('priceInr must be a number between 0 and 100000.');
      }
      const sortOrder = Number(obj.sort_order ?? 1);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) {
        throw new Error('sort_order must be an integer between 0 and 999.');
      }
      const rawFeatures = Array.isArray(obj.features)
        ? obj.features.map((f) => String(f).trim()).filter(Boolean)
        : [];
      if (rawFeatures.length === 0) {
        throw new Error('features must contain at least 1 bullet item.');
      }
      const rawPlacements = Array.isArray(obj.placements)
        ? obj.placements.map((p) => String(p).trim()).filter((p) => VALID_PLACEMENTS.has(p as PricingPlacementKey))
        : [];
      if (rawPlacements.length === 0) {
        throw new Error(
          'placements must contain at least one of ask_quota_3, disha_week_2, detailed_report, guide_call.'
        );
      }
      const rawCohorts = Array.isArray(obj.cohorts)
        ? obj.cohorts.map((c) => String(c).trim()).filter(Boolean)
        : [];
      const variant = (typeof obj.variant === 'string' && obj.variant.trim() ? obj.variant.trim() : 'A')
        .toUpperCase()
        .slice(0, 16);
      const roundedPrice = Math.round(priceInr);
      const defaultPriceLabel =
        billingCycle === 'month'
          ? `₹${roundedPrice}/month`
          : billingCycle === 'one_time'
            ? `₹${roundedPrice} one-time`
            : `₹${roundedPrice}`;
      const priceLabel = optStr(obj, 'priceLabel', 60) || defaultPriceLabel;
      const row: PricingPlanRow = {
        id: reqId(obj, `pricing_${planKey}_${variant.toLowerCase()}`),
        planKey: planKey as PricingPlanKey,
        name: reqStr(obj, 'name', 80),
        tagline: reqStr(obj, 'tagline', 180),
        priceInr: roundedPrice,
        billingCycle: billingCycle as PricingBillingCycle,
        priceLabel,
        features: rawFeatures.slice(0, 8),
        placements: rawPlacements as PricingPlacementKey[],
        variant,
        cohorts: rawCohorts.slice(0, 20),
        sort_order: sortOrder,
        status,
        updatedAt,
      };
      return row;
    }
  }
}
