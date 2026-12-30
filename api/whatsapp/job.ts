export interface WaQueueJobSummary {
  disabled: true;
  checkedCalls: 0;
  enqueuedCallReminders: 0;
  checkedReleasedPacks: 0;
  enqueuedDay7CheckIns: 0;
  enqueuedDay30CheckIns: 0;
  ranAt: string;
}

/**
 * Phase 1c: WhatsApp queue scanning is disabled. All reminders run via Web Push + in-app banners.
 */
export async function runWaQueueJob(now: Date = new Date()): Promise<WaQueueJobSummary> {
  return {
    disabled: true,
    checkedCalls: 0,
    enqueuedCallReminders: 0,
    checkedReleasedPacks: 0,
    enqueuedDay7CheckIns: 0,
    enqueuedDay30CheckIns: 0,
    ranAt: now.toISOString(),
  };
}
