/**
 * Admin CLI script to audit all stored answers in Firestore for verdict vs. opening-text
 * consistency across English, Hindi, and Hinglish.
 *
 * Usage:
 *   npm run audit:verdicts
 *   npx tsx scripts/auditStoredVerdicts.ts --include-beta1 --include-test
 */

import {auditStoredAnswersForVerdictConsistency} from '../api/console/dataService.ts';

async function main() {
  const args = new Set(process.argv.slice(2));
  const includeBeta1 = args.has('--include-beta1');
  const includeTestData = args.has('--include-test');
  const noFail = args.has('--no-fail');

  try {
    const report = await auditStoredAnswersForVerdictConsistency({
      includeBeta1,
      includeTestData,
    });

    console.log(
      `[verdict-audit] auditedAt=${report.auditedAt} scanned=${report.scannedCount} passed=${report.passedCount} failed=${report.failedCount} skipped=${report.skippedCount}`
    );

    if (report.failures.length === 0) {
      console.log('[verdict-audit] No verdict/text mismatches found.');
      return;
    }

    console.log('\nFailing stored answers:');
    for (const f of report.failures) {
      console.log(
        `- ${f.id} [${f.sourceDb}] (${f.language}) verdict="${f.storedVerdict}" vs opening="${f.matchedPhrase ?? f.actualBucket}" | storedValidation=${String(f.storedValidationPassed)} | snippet="${f.openingSnippet.slice(0, 110)}"`
      );
    }

    if (!noFail) {
      process.exitCode = 1;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[verdict-audit] Failed to read Firestore: ${msg}`);
    process.exitCode = 2;
  }
}

void main();
