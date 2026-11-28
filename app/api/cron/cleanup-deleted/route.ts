import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Entry } from '@/models/Entry';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handleCleanup(request);
}

export async function POST(request: NextRequest) {
  return handleCleanup(request);
}

async function handleCleanup(request: NextRequest) {
  try {
    // 1. Authorization Check
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');
    const { searchParams } = new URL(request.url);
    const querySecret = searchParams.get('secret');

    // Only enforce CRON_SECRET if it is configured and running in production
    if (process.env.NODE_ENV === 'production' && cronSecret) {
      const isValidBearer = authHeader === `Bearer ${cronSecret}`;
      const isValidQuery = querySecret === cronSecret;

      if (!isValidBearer && !isValidQuery) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized: Invalid cron secret' },
          { status: 401 }
        );
      }
    }

    // 2. Retention window (default 30 days, or customizable via ?days=)
    // Passing ?days=0 immediately purges all soft-deleted records
    const daysParam = searchParams.get('days');
    const retentionDays =
      daysParam !== null && !isNaN(Number(daysParam))
        ? Math.max(0, Number(daysParam))
        : 30;

    const cutoffDate =
      retentionDays === 0
        ? new Date()
        : new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

    // 3. Connect DB and perform permanent hard deletion
    await connectDB();

    const deleteFilter: Record<string, any> = {
      deletedAt: { $ne: null, $lte: cutoffDate },
    };

    const deleteResult = await Entry.deleteMany(deleteFilter);

    return NextResponse.json(
      {
        success: true,
        message: `Permanently deleted ${deleteResult.deletedCount} soft-deleted entries older than ${retentionDays} day(s).`,
        deletedCount: deleteResult.deletedCount,
        retentionDays,
        cutoffDate: cutoffDate.toISOString(),
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('Error in cleanup-deleted cron job:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
