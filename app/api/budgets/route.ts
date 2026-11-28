import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Budget } from '@/models/Budget';
import { getAuthUserId, resolveSessionUser } from '@/lib/auth';
import { PutBudgetsSchema, type BudgetEntryInput } from '@/lib/validations/budget';

export async function GET(request: NextRequest) {
  try {
    const rawUserId = await getAuthUserId(request);
    if (!rawUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Missing or invalid session' },
        { status: 401 }
      );
    }
    const sessionUser = await resolveSessionUser(rawUserId);
    const userId = sessionUser?.userId || rawUserId;

    await connectDB();
    const budgets = await Budget.find({ userId }).sort({ createdAt: 1 });

    return NextResponse.json(
      {
        success: true,
        budgets: budgets.map((b) => ({
          category: b.category,
          limitPaise: b.limitPaise,
        })),
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('GET /api/budgets error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const rawUserId = await getAuthUserId(request);
    if (!rawUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Missing or invalid session' },
        { status: 401 }
      );
    }
    const sessionUser = await resolveSessionUser(rawUserId);
    const userId = sessionUser?.userId || rawUserId;

    const body = await request.json().catch(() => null);
    const validation = PutBudgetsSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: 'Validation Error', details: validation.error.format() },
        { status: 400 }
      );
    }

    // Normalize input to array of BudgetEntryInput
    let entriesToProcess: BudgetEntryInput[] = [];
    if (Array.isArray(validation.data)) {
      entriesToProcess = validation.data;
    } else if ('budgets' in validation.data) {
      entriesToProcess = validation.data.budgets;
    } else {
      entriesToProcess = [validation.data];
    }

    await connectDB();

    for (const item of entriesToProcess) {
      if (item.limitPaise === 0) {
        // limitPaise: 0 removes the budget cap
        await Budget.deleteOne({ userId, category: item.category });
      } else {
        // Upsert budget cap
        await Budget.findOneAndUpdate(
          { userId, category: item.category },
          { $set: { limitPaise: item.limitPaise } },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
      }
    }

    // Return the updated list of budgets
    const updatedBudgets = await Budget.find({ userId }).sort({ createdAt: 1 });

    return NextResponse.json(
      {
        success: true,
        budgets: updatedBudgets.map((b) => ({
          category: b.category,
          limitPaise: b.limitPaise,
        })),
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('PUT /api/budgets error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
