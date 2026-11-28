import fs from 'fs';
import path from 'path';

// 1. Load .env.local if present
try {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const k = trimmed.slice(0, idx).trim();
        let v = trimmed.slice(idx + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1);
        }
        process.env[k] = v;
      }
    }
  }
} catch {}

import { connectDB } from '../lib/db';
import { Entry } from '../models/Entry';

async function main() {
  console.log('=== Kharcha Permanent Deletion Cron Job (Local / Manual) ===\n');

  // Parse CLI flags: e.g. --all (purge all deleted entries immediately) or --days <num>
  const args = process.argv.slice(2);
  const isAll = args.includes('--all') || args.includes('-a');
  let retentionDays = 30;

  const daysIdx = args.indexOf('--days');
  if (daysIdx !== -1 && args[daysIdx + 1]) {
    const parsed = Number(args[daysIdx + 1]);
    if (!isNaN(parsed) && parsed >= 0) {
      retentionDays = parsed;
    }
  }

  if (isAll) {
    retentionDays = 0;
  }

  const cutoff =
    retentionDays === 0
      ? new Date()
      : new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  console.log(`• Mode: ${retentionDays === 0 ? 'Purge ALL soft-deleted records' : `Purge soft-deleted records older than ${retentionDays} days`}`);
  console.log(`• Cutoff timestamp: ${cutoff.toISOString()}`);
  console.log('• Connecting to MongoDB...');

  await connectDB();
  console.log('✓ Connected to MongoDB.\n');

  // Count matching entries
  const query = { deletedAt: { $ne: null, $lte: cutoff } };
  const countBefore = await Entry.countDocuments(query);

  if (countBefore === 0) {
    console.log('✨ No soft-deleted entries found to purge. Database is clean!');
    process.exit(0);
  }

  console.log(`Found ${countBefore} soft-deleted entries eligible for permanent deletion.`);
  const deleteResult = await Entry.deleteMany(query);

  console.log(`\n✓ Success! Permanently removed ${deleteResult.deletedCount} entries from the database.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('\n❌ Cron cleanup error:', err);
  process.exit(1);
});
