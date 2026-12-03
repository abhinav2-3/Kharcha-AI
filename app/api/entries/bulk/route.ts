import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Entry } from '@/models/Entry';
import { getAuthUserId, resolveSessionUser } from '@/lib/auth';
import { BulkCreateEntriesSchema } from '@/lib/validations/entry';

export async function POST(request: NextRequest) {
  try {
    const rawUserId = await getAuthUserId(request);
    if (!rawUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Missing or invalid guest session' },
        { status: 401 }
      );
    }
    const sessionUser = await resolveSessionUser(rawUserId);
    const userId = sessionUser?.userId || rawUserId;

    const body = await request.json().catch(() => null);
    const validation = BulkCreateEntriesSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: 'Validation Error', details: validation.error.format() },
        { status: 400 }
      );
    }

    await connectDB();

    const items = validation.data.entries;
    const clientIds = items.map((i) => i.clientId);
    const existing = await Entry.find({ userId, clientId: { $in: clientIds } }).lean();
    const existingSet = new Set(existing.map((e) => e.clientId));

    const docsToInsert = items
      .filter((item) => !existingSet.has(item.clientId))
      .map((item) => {
        const spentAt = item.spentAt
          ? new Date(item.spentAt)
          : new Date(`${item.spentOn}T12:00:00+05:30`);
        return {
          userId,
          clientId: item.clientId,
          rawText: item.rawText.slice(0, 500),
          source: item.source,
          amount: item.amountPaise,
          type: item.type,
          category: item.category,
          categoryHint: item.categoryHint ?? null,
          mode: item.mode,
          note: item.note ?? null,
          personName:
            item.type === 'lent' || item.type === 'borrowed'
              ? item.personName?.trim() || null
              : item.personName ?? null,
          isSettled: Boolean(item.isSettled),
          settledAt: item.isSettled ? new Date() : null,
          referenceNumber: item.referenceNumber ?? null,
          spentAt: isNaN(spentAt.getTime()) ? new Date() : spentAt,
          spentOn: item.spentOn,
          parseStatus: item.parseStatus ?? 'manual',
          deletedAt: null,
        };
      });

    const inserted = docsToInsert.length > 0 ? await Entry.insertMany(docsToInsert) : [];

    return NextResponse.json(
      {
        success: true,
        entries: [...existing, ...inserted],
        insertedCount: inserted.length,
      },
      { status: inserted.length > 0 ? 201 : 200 }
    );
  } catch (error) {
    console.error('Error in POST /api/entries/bulk:', error);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
