import {beforeEach} from 'vitest';
import {resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';

/**
 * Global Vitest isolation hook:
 * Ensures every single test runs against a clean isolated in-memory Firestore
 * (or dedicated emulator when FIRESTORE_EMULATOR_HOST is explicitly set) and
 * NEVER opens a connection to the live production/preview Firestore database.
 */
beforeEach(() => {
  resetIsolatedTestDbForTest();
});
