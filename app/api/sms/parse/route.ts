import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { getAuthUserId, resolveSessionUser } from '@/lib/auth';
import { checkRateLimit, recordRateLimitHit } from '@/lib/ratelimit';
import { connectDB } from '@/lib/db';
import { DEFAULT_EXPENSE_CATEGORY, DEFAULT_INCOME_CATEGORY } from '@/lib/constants';
import { getISTDateString } from '@/lib/parser/normalize';
import { extractBankSms, splitSmsMessages } from '@/lib/sms/templates';
import { looksLikePersonName } from '@/lib/sms/personHeuristic';
import { inferCategoriesForMerchants } from '@/lib/sms/categorizer';
import type { SmsParseCandidate } from '@/lib/sms/types';

const ParseSmsInputSchema = z.object({
  rawText: z.string().min(1, 'Paste at least one SMS message').max(20000),
});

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
    const validation = ParseSmsInputSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: 'Validation Error', details: validation.error.format() },
        { status: 400 }
      );
    }

    const messages = splitSmsMessages(validation.data.rawText).slice(0, 50);
    if (messages.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No SMS messages detected' },
        { status: 400 }
      );
    }

    const today = getISTDateString();

    // Step 1: Deterministic regex extraction + person-name heuristic (zero AI cost)
    const extractedList = messages.map((rawSms) => {
      const extracted = extractBankSms(rawSms);
      const isPerson = extracted?.counterparty
        ? looksLikePersonName(extracted.counterparty)
        : false;
      return { rawSms, extracted, isPerson };
    });

    // Step 2: Collect ONLY non-person merchant names for a single batched AI category inference call
    const merchantsToCategorize = extractedList
      .filter((item) => item.extracted && item.extracted.counterparty && !item.isPerson)
      .map((item) => ({
        name: item.extracted!.counterparty!,
        direction: item.extracted!.direction,
      }));

    let categoryMap = new Map<string, SmsParseCandidate['category']>();

    if (merchantsToCategorize.length > 0) {
      await connectDB();
      const isGuest = !sessionUser?.googleSub;
      const rateLimitResult = await checkRateLimit(userId, isGuest);
      if (!rateLimitResult.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: 'RATE_LIMIT_EXCEEDED',
            message: rateLimitResult.message,
            retryAfter: rateLimitResult.retryAfterSeconds,
          },
          { status: 429 }
        );
      }

      categoryMap = await inferCategoriesForMerchants(merchantsToCategorize);
      await recordRateLimitHit(userId);
    }

    // Step 3: Build review candidates (never auto-saved)
    const candidates: SmsParseCandidate[] = extractedList.map(({ rawSms, extracted, isPerson }) => {
      if (!extracted) {
        return {
          id: uuidv4(),
          rawSms,
          matched: false,
          bankName: null,
          templateId: null,
          amountPaise: null,
          type: 'expense',
          category: DEFAULT_EXPENSE_CATEGORY,
          mode: 'upi',
          spentOn: today,
          counterparty: null,
          personName: null,
          isPossiblePerson: false,
          referenceNumber: null,
          note: rawSms.slice(0, 60),
        };
      }

      const defaultType = extracted.direction === 'credit' ? 'income' : 'expense';
      const defaultCategory =
        extracted.direction === 'credit' ? DEFAULT_INCOME_CATEGORY : DEFAULT_EXPENSE_CATEGORY;

      const inferredCategory =
        !isPerson && extracted.counterparty
          ? categoryMap.get(extracted.counterparty.toLowerCase()) || defaultCategory
          : defaultCategory;

      return {
        id: uuidv4(),
        rawSms,
        matched: true,
        bankName: extracted.bankName,
        templateId: extracted.templateId,
        amountPaise: extracted.amountPaise,
        type: defaultType,
        category: inferredCategory,
        mode: extracted.mode,
        spentOn: extracted.spentOn,
        counterparty: extracted.counterparty,
        personName: isPerson ? extracted.counterparty : null,
        isPossiblePerson: isPerson,
        referenceNumber: extracted.referenceNumber,
        note: extracted.counterparty,
      };
    });

    return NextResponse.json({
      success: true,
      candidates,
    });
  } catch (error) {
    console.error('Error in POST /api/sms/parse:', error);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
