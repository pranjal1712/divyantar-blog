import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  CLARITY_PRODUCTS,
  buildFreeAccessEntitlement,
  createFreeEntitlement,
  getUserEntitlement,
  isPreviewOrDevHost,
  resetOrdersMemoryForTest,
} from '../api/orders/service.ts';

describe('Phase 1c Free Access Model (no payment / no Razorpay)', () => {
  beforeEach(() => {
    resetOrdersMemoryForTest();
  });

  it('sets CLARITY_PRODUCTS amounts to canonical pricing catalog values (retiring ₹0 placeholders)', () => {
    expect(CLARITY_PRODUCTS.clarity_pack.amount).toBe(299);
    expect(CLARITY_PRODUCTS.clarity_pack.includesGuideCall).toBe(false);
    expect(CLARITY_PRODUCTS.clarity_pack_call.amount).toBe(1399);
    expect(CLARITY_PRODUCTS.clarity_pack_call.includesGuideCall).toBe(true);
    expect(CLARITY_PRODUCTS.guide_call.amount).toBe(1000);
    expect(CLARITY_PRODUCTS.guide_call.includesGuideCall).toBe(true);
  });

  it('recognizes preview and dev hosts accurately', () => {
    expect(isPreviewOrDevHost('localhost:3000')).toBe(true);
    expect(isPreviewOrDevHost('127.0.0.1:3000')).toBe(true);
    expect(
      isPreviewOrDevHost('ais-dev-cf2jrflmptdpoxz7477yp2-491029098429.asia-southeast1.run.app')
    ).toBe(true);
    expect(
      isPreviewOrDevHost('ais-pre-cf2jrflmptdpoxz7477yp2-491029098429.asia-southeast1.run.app')
    ).toBe(true);

    expect(isPreviewOrDevHost('app.divtara.com')).toBe(false);
    expect(isPreviewOrDevHost('divtara-prod-12345.asia-southeast1.run.app')).toBe(false);
    expect(isPreviewOrDevHost('')).toBe(false);
  });

  it('grants free Disha & guide-call access automatically without payment', async () => {
    const ent = buildFreeAccessEntitlement('uid_free_user_1');
    expect(ent.uid).toBe('uid_free_user_1');
    expect(ent.clarityPack).toBe(true);
    expect(ent.guideCallIncluded).toBe(true);
    expect(ent.mode).toBe('FREE');

    const {order, entitlement} = await createFreeEntitlement(
      'uid_test_1',
      'clarity_pack_call'
    );
    expect(order.amount).toBe(0);
    expect(order.mode).toBe('FREE');
    expect(order.status).toBe('free_granted');
    expect(entitlement.clarityPack).toBe(true);
    expect(entitlement.guideCallIncluded).toBe(true);

    const fetched = await getUserEntitlement('uid_test_1');
    expect(fetched?.clarityPack).toBe(true);
    expect(fetched?.guideCallIncluded).toBe(true);
  });

  it('has removed razorpayStub.ts and PaymentSheet.tsx completely from the codebase', () => {
    expect(fs.existsSync(path.resolve(__dirname, '../api/orders/razorpayStub.ts'))).toBe(false);
    expect(
      fs.existsSync(path.resolve(__dirname, '../src/components/overlays/PaymentSheet.tsx'))
    ).toBe(false);
  });
});
