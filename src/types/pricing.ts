import type {PillarKey} from './compass.ts';

export type PricingPlacementKey =
  | 'ask_quota_3'
  | 'disha_week_2'
  | 'detailed_report'
  | 'guide_call';

export type PricingPlanKey = 'disha_plus' | 'guide_plan' | 'guide_call';

export type PricingBillingCycle = 'month' | 'one_time' | 'per_call';

export type PricingEventType =
  | 'paywall_view'
  | 'plan_selected'
  | 'unlock_click'
  | 'dismiss';

export interface PricingPlanConfig {
  id: string;
  planKey: PricingPlanKey;
  name: string;
  tagline: string;
  priceInr: number;
  billingCycle: PricingBillingCycle;
  priceLabel: string;
  features: string[];
  placements: PricingPlacementKey[];
  variant: string;
  cohorts: string[];
  sort_order: number;
}

export interface SimulatedPlanUnlock {
  id: string;
  uid: string;
  planKey: PricingPlanKey;
  placement: PricingPlacementKey;
  priceVariant: string;
  priceInr: number;
  cohort: string;
  pillar: PillarKey | null;
  simulated: true;
  unlockedAt: string;
}

export interface PricingEventRecord {
  id: string;
  uid: string | null;
  event: PricingEventType;
  placement: PricingPlacementKey;
  planKey: PricingPlanKey;
  priceVariant: string;
  priceInr: number;
  cohort: string;
  pillar: PillarKey | null;
  timeToDecisionMs: number | null;
  dateIst: string;
  createdAt: string;
}

export interface PricingConfigResponse {
  testMode: true;
  testBadge: string;
  askSoftPaywallAfter: number;
  askDailyTestingLimit: number;
  cohort: string;
  priceVariant: string;
  plans: PricingPlanConfig[];
  unlockedPlans: Partial<Record<PricingPlanKey, SimulatedPlanUnlock>>;
}

export interface PricingConversionRow {
  key: string;
  label: string;
  views: number;
  planSelections: number;
  unlockClicks: number;
  dismissals: number;
  conversionPct: number;
  medianTimeToDecisionMs: number | null;
}

export interface PricingTestInsights {
  totalViews: number;
  totalPlanSelections: number;
  totalUnlockClicks: number;
  totalDismissals: number;
  uniqueViewers: number;
  uniqueUnlockers: number;
  overallConversionPct: number;
  avgTimeToDecisionMs: number | null;
  medianTimeToDecisionMs: number | null;
  byPlacement: PricingConversionRow[];
  byPlan: PricingConversionRow[];
  byVariant: PricingConversionRow[];
  byCohort: PricingConversionRow[];
  byPillar: PricingConversionRow[];
}
