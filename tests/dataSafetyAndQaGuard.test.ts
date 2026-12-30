import {describe, expect, it} from 'vitest';
import {bulkDeleteQaAccounts, seedConsoleUserForTest} from '../api/console/service.ts';
import {
  firebaseAppletConfig,
  getActiveFirestoreTarget,
  getAdminDb,
  isUsingIsolatedTestDb,
} from '../api/firebaseAdmin.ts';
import {seedExistingUserForTest} from '../api/onboarding/service.ts';
import {isPreviewOrDevHost} from '../api/orders/service.ts';
import {
  createOpenLoopFromContextChip,
  listUserOpenLoops,
  sortBrainDumpAndSaveLoops,
  updateOpenLoop,
} from '../api/rooms/service.ts';
import {
  DataSafetyGuardError,
  PROTECTED_BETA_TEST_PHONE,
  assertSafeBulkDelete,
  assertSafeUserSeed,
  isQaScopedUid,
} from '../api/safety/dataSafetyGuard.ts';
import {extractFreeTextFromBody} from '../api/safety/middleware.ts';
import {
  FirestorePersistenceError,
  handleFirestoreWriteError,
  runWithRequestHost,
} from '../api/storageHealth.ts';

describe('P0 Data Safety: Test DB Isolation & Production/Preview qa_ Prefix Guard', () => {
  it('routes getAdminDb() strictly to an isolated test DB (NEVER the live Firestore database)', async () => {
    expect(isUsingIsolatedTestDb()).toBe(true);
    const target = getActiveFirestoreTarget();
    expect(target.mode).not.toBe('live');
    expect(target.projectId).not.toBe(firebaseAppletConfig.projectId);
    expect(target.databaseId).not.toBe(firebaseAppletConfig.firestoreDatabaseId);

    const db = getAdminDb() as unknown as Record<string, unknown>;
    expect(db.__isIsolatedTestDb === true || Boolean(process.env.FIRESTORE_EMULATOR_HOST)).toBe(true);

    // Verify full read/write/delete lifecycle operates on the isolated test DB
    const qaUid = 'qa_isolation_check_1';
    const created = await createOpenLoopFromContextChip({
      uid: qaUid,
      area: 'artha',
      chipKey: 'loan_lend',
    });
    expect(created.dueDate).toBeNull();
    const loaded = await listUserOpenLoops(qaUid);
    expect(loaded.some((l) => l.id === created.id)).toBe(true);
  });

  it('allows normal single-user open-loop writes (chip, brain dump, update) for non-qa_ signed-in users', async () => {
    // Runs strictly against isolated test DB, verifying data-safety guard NEVER blocks normal user writes
    const normalUid = 'ph_normal_signed_in_user_1';
    const chipLoop = await createOpenLoopFromContextChip({
      uid: normalUid,
      area: 'artha',
      chipKey: 'loan_lend',
    });
    expect(chipLoop.uid).toBe(normalUid);
    expect(chipLoop.dueDate).toBeNull();

    const dump = await sortBrainDumpAndSaveLoops({
      uid: normalUid,
      rawText: 'Friend Amit wants 4 lakh loan, decide by 20 Dec.',
      language: 'en',
      defaultArea: 'artha',
      now: new Date('2026-12-07T06:00:00Z'),
    });
    expect(dump.ok).toBe(true);
    expect(dump.loops.length).toBeGreaterThanOrEqual(1);
    expect(dump.loops.some((l) => /amit/i.test(l.text))).toBe(true);

    const updated = await updateOpenLoop({
      uid: normalUid,
      loopId: chipLoop.id,
      action: 'settle',
      settledReason: 'Done',
    });
    expect(updated?.status).toBe('settled');

    const remainingOpen = (await listUserOpenLoops(normalUid)).filter((l) => l.status === 'open');
    expect(remainingOpen.some((l) => /amit/i.test(l.text))).toBe(true);
  });

  it('excludes enum chipKey and dueDate from safety free-text extraction while still scanning customText', () => {
    // Cold-start chip tap contains no user free text
    expect(
      extractFreeTextFromBody({area: 'artha', chipKey: 'loan_lend', language: 'en'})
    ).toEqual([]);

    // Setting due date contains no user free text
    expect(
      extractFreeTextFromBody({action: 'set_due_date', dueDate: '2026-12-20'})
    ).toEqual([]);

    // Custom text and brain-dump rawText MUST still be extracted for safety scanning
    expect(
      extractFreeTextFromBody({
        area: 'artha',
        chipKey: 'loan_lend',
        customText: 'Friend Amit wants 4 lakh loan',
      })
    ).toEqual(['Friend Amit wants 4 lakh loan']);
  });

  it('recognizes AI Studio preview/proxy hosts for memory fallback and fails closed with 503 on published hosts', () => {
    expect(isPreviewOrDevHost('ais-dev-cf2jrflmptdpoxz7477yp2-491029098429.asia-southeast1.run.app')).toBe(true);
    expect(isPreviewOrDevHost('ais-pre-cf2jrflmptdpoxz7477yp2-491029098429.asia-southeast1.run.app')).toBe(true);
    expect(isPreviewOrDevHost('foo.scf.usercontent.goog')).toBe(true);
    expect(isPreviewOrDevHost('10.128.0.5:3000')).toBe(true);
    expect(isPreviewOrDevHost('divtara.ai.studio')).toBe(false);
    expect(isPreviewOrDevHost('divtara-prod-491029098429.asia-southeast1.run.app')).toBe(false);

    // Preview host allows in-memory fallback without throwing
    runWithRequestHost('ais-dev-cf2jrflmptdpoxz7477yp2-491029098429.asia-southeast1.run.app', () => {
      expect(() => handleFirestoreWriteError('openLoops.set', new Error('7 PERMISSION_DENIED'))).not.toThrow();
    });

    // Published host throws FirestorePersistenceError with "Couldn't save, try again"
    runWithRequestHost('divtara.ai.studio', () => {
      expect(() => handleFirestoreWriteError('openLoops.set', new Error('7 PERMISSION_DENIED'))).toThrow(
        FirestorePersistenceError
      );
      try {
        handleFirestoreWriteError('openLoops.set', new Error('7 PERMISSION_DENIED'));
      } catch (err) {
        expect(err).toBeInstanceOf(FirestorePersistenceError);
        expect((err as FirestorePersistenceError).message).toBe("Couldn't save, try again");
        expect((err as FirestorePersistenceError).statusCode).toBe(503);
      }
    });
  });

  it('refuses bulk deletes in production/preview for any non-qa_ UID or empty list', async () => {
    expect(isQaScopedUid('qa_e2e_123')).toBe(true);
    expect(isQaScopedUid('qa_')).toBe(false);
    expect(isQaScopedUid('ph_realuser123')).toBe(false);
    expect(isQaScopedUid('user_ankit')).toBe(false);

    // Empty UID list must be refused
    expect(() => assertSafeBulkDelete([], {forceEnforce: true})).toThrow(DataSafetyGuardError);

    // Real preview/prod UIDs must be refused
    expect(() =>
      assertSafeBulkDelete(['ph_real_account_98765'], {forceEnforce: true})
    ).toThrow(DataSafetyGuardError);

    // Mixed list containing even ONE non-qa_ UID must be refused completely
    await expect(
      bulkDeleteQaAccounts(['qa_safe_1', 'ph_real_user_2'], {forceEnforce: true})
    ).rejects.toThrow(DataSafetyGuardError);

    // Pure qa_ UID list is permitted and cleans up only those qa_ accounts
    const qaUid = 'qa_bulk_cleanup_ok';
    await createOpenLoopFromContextChip({
      uid: qaUid,
      area: 'artha',
      chipKey: 'loan_lend',
    });
    expect((await listUserOpenLoops(qaUid)).length).toBeGreaterThan(0);

    const res = await bulkDeleteQaAccounts([qaUid], {forceEnforce: true});
    expect(res.ok).toBe(true);
    expect(res.deletedUids).toEqual([qaUid]);
    expect(await listUserOpenLoops(qaUid)).toHaveLength(0);
  });

  it('refuses seeding non-qa_ UIDs or the static-login test phone (+919999999999) in production/preview', () => {
    expect(() =>
      assertSafeUserSeed('ph_preview_real_user', '+919876543210', {forceEnforce: true})
    ).toThrow(DataSafetyGuardError);

    expect(() =>
      assertSafeUserSeed('qa_seed_with_protected_phone', PROTECTED_BETA_TEST_PHONE, {
        forceEnforce: true,
      })
    ).toThrow(DataSafetyGuardError);

    expect(() =>
      seedConsoleUserForTest(
        {uid: 'real_user_999', name: 'Real User', phone: '+919876543210'},
        {forceEnforce: true}
      )
    ).toThrow(DataSafetyGuardError);

    expect(() =>
      seedExistingUserForTest(
        'real_user_999',
        {
          uid: 'real_user_999',
          phone: '+919876543210',
          name: 'Real User',
          language: 'en',
          consent: {
            isOver18: true,
            acceptedDataUse: true,
            policyVersion: 'v1',
            acceptedAt: new Date().toISOString(),
          },
          onboardingCompleted: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {forceEnforce: true}
      )
    ).toThrow(DataSafetyGuardError);

    // qa_-prefixed seed with non-protected phone succeeds
    expect(() =>
      seedConsoleUserForTest(
        {uid: 'qa_seed_ok_1', name: 'QA Tester', phone: '+919000100001'},
        {forceEnforce: true}
      )
    ).not.toThrow();
  });

  it('supports optional 1-tap "By when?" set_due_date without inventing deadlines on cold-start chips', async () => {
    const qaUid = 'qa_no_invented_deadline_1';
    const loop = await createOpenLoopFromContextChip({
      uid: qaUid,
      area: 'artha',
      chipKey: 'loan_lend',
    });
    expect(loop.dueDate).toBeNull();
    expect(loop.alertEnabled).toBe(false);

    // User explicitly picks a deadline via 1-tap "By when?" picker
    const dated = await updateOpenLoop({
      uid: qaUid,
      loopId: loop.id,
      action: 'set_due_date',
      dueDate: '2026-12-20',
    });
    expect(dated?.dueDate).toBe('2026-12-20');
    expect(dated?.alertEnabled).toBe(true);

    // User can clear the deadline back to null ("No deadline")
    const cleared = await updateOpenLoop({
      uid: qaUid,
      loopId: loop.id,
      action: 'set_due_date',
      dueDate: null,
    });
    expect(cleared?.dueDate).toBeNull();
    expect(cleared?.alertEnabled).toBe(false);
  });
});
