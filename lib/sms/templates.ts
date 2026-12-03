import { getISTDateString } from '@/lib/parser/normalize';
import type { BankSmsTemplate, SmsDirection, SmsExtractedFields } from './types';

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/**
 * Parses common Indian bank SMS date formats into YYYY-MM-DD (clamped to today if future).
 * Supports: DD-MM-YY, DD-MM-YYYY, DD/MM/YY, DD/MM/YYYY, DD-MMM-YY, DDMMMYY, YYYY-MM-DD.
 */
export function parseSmsDate(raw: string | null | undefined, fallbackDate = new Date()): string {
  const today = getISTDateString(fallbackDate);
  if (!raw) return today;

  const s = raw.trim();

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s > today ? today : s;
  }

  // DD-MM-YY or DD/MM/YY or DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const mon = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const iso = `${year}-${mon}-${day}`;
    if (!isNaN(Date.parse(iso))) {
      return iso > today ? today : iso;
    }
  }

  // DD-MMM-YY, DD MMM YYYY, DDMMMYY (e.g. 26-Nov-26 or 26Nov26)
  const dmmmy = s.match(/^(\d{1,2})[-\s/]?([A-Za-z]{3})[-\s/]?(\d{2,4})$/);
  if (dmmmy) {
    const day = dmmmy[1].padStart(2, '0');
    const mon = MONTHS[dmmmy[2].toLowerCase()];
    const year = dmmmy[3].length === 2 ? `20${dmmmy[3]}` : dmmmy[3];
    if (mon) {
      const iso = `${year}-${mon}-${day}`;
      if (!isNaN(Date.parse(iso))) {
        return iso > today ? today : iso;
      }
    }
  }

  return today;
}

function parseAmountToPaise(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 10_000_000) return null;
  return Math.round(num * 100);
}

function cleanCounterparty(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/[.,;:\-]+$/, '')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 100) : null;
}

function inferMode(sms: string): SmsExtractedFields['mode'] {
  if (/\b(upi|vpa|rrn|gpay|phonepe|paytm|bhim)\b/i.test(sms)) return 'upi';
  if (/\b(debit card|credit card|card\s*\*?\d+|pos|atm)\b/i.test(sms)) return 'card';
  if (/\b(neft|imps|rtgs|netbanking|bank transfer)\b/i.test(sms)) return 'bank_transfer';
  return 'upi';
}

/**
 * Extensible per-bank SMS template registry.
 * Add new bank templates here without modifying core parsing logic.
 */
export const BANK_SMS_TEMPLATES: BankSmsTemplate[] = [
  // 1. Standard UPI "Sent Rs.X from A/c *XXXX on DD-MM-YY to <Name>.RRN <ref>..."
  //    (e.g. "Sent Rs.20.00 from A/c *4368 on 26-11-26 to Shri Shri Balaji swadisht Pani.RRN 633014734163.Avl Bal Rs.2727.03...")
  {
    id: 'upi-sent-received-ac',
    bankName: 'UPI Bank Alert',
    match: (sms) =>
      /\b(sent|received)\s+(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?\s+(?:from|in)\s+a\/?c/i.test(sms),
    extract: (sms) => {
      const m = sms.match(
        /\b(sent|received)\s+(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:from|in)\s+a\/?c\s*[*xX]*(\d{3,4})?\s+on\s+([0-9A-Za-z/-]+)\s+(?:to|from)\s+(.+?)(?:\.\s*RRN|\s+RRN|\.\s*Ref|\s+Ref|\.\s*Avl|$)/i
      );
      if (!m) return null;

      const direction: SmsDirection = m[1].toLowerCase() === 'received' ? 'credit' : 'debit';
      const amountPaise = parseAmountToPaise(m[2]);
      if (!amountPaise) return null;

      const rrnMatch = sms.match(/\b(?:RRN|UTR|Ref(?:\s*No)?\.?)\s*[:#-]?\s*([A-Za-z0-9]{6,24})/i);

      return {
        amountPaise,
        direction,
        accountLast4: m[3] || null,
        spentOn: parseSmsDate(m[4]),
        counterparty: cleanCounterparty(m[5]),
        referenceNumber: rrnMatch?.[1] || null,
        mode: inferMode(sms),
        bankName: 'UPI Bank Alert',
        templateId: 'upi-sent-received-ac',
      };
    },
  },

  // 2. HDFC Bank UPI / Debit Alert
  //    e.g. "Amt Sent Rs.500.00 From HDFC Bank A/C *1234 On 26-11-26 To V MART Ref 123456789012"
  {
    id: 'hdfc-bank-alert',
    bankName: 'HDFC Bank',
    match: (sms) => /\bhdfc\b/i.test(sms) && /(?:rs\.?|inr|₹)\s*[\d,]+/i.test(sms),
    extract: (sms) => {
      const amtMatch = sms.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      const amountPaise = parseAmountToPaise(amtMatch?.[1]);
      if (!amountPaise) return null;

      const direction: SmsDirection = /\b(credited|received|deposited)\b/i.test(sms)
        ? 'credit'
        : 'debit';
      const dateMatch = sms.match(/\bon\s+(\d{1,2}[-/][A-Za-z0-9]{2,3}[-/]\d{2,4})/i);
      const partyMatch = sms.match(
        /\b(?:to|at|from)\s+([A-Za-z0-9\s.&'-]{2,60}?)(?=\s+(?:on|ref|rrn|utr|avl|not\s+you)|\.|$)/i
      );
      const refMatch = sms.match(/\b(?:Ref(?:\s*No)?|RRN|UTR)\s*[:#-]?\s*([A-Za-z0-9]{6,24})/i);
      const acMatch = sms.match(/a\/?c\s*[*xX]*(\d{3,4})/i);

      return {
        amountPaise,
        direction,
        accountLast4: acMatch?.[1] || null,
        spentOn: parseSmsDate(dateMatch?.[1]),
        counterparty: cleanCounterparty(partyMatch?.[1]),
        referenceNumber: refMatch?.[1] || null,
        mode: inferMode(sms),
        bankName: 'HDFC Bank',
        templateId: 'hdfc-bank-alert',
      };
    },
  },

  // 3. SBI UPI / Account Alert
  //    e.g. "Dear UPI user A/C X1234 debited by 250.0 on date 26Nov26 trf to ZOMATO Refno 633014734163"
  {
    id: 'sbi-bank-alert',
    bankName: 'SBI',
    match: (sms) => /\b(sbi|dear upi user)\b/i.test(sms) && /\b(debited|credited)\b/i.test(sms),
    extract: (sms) => {
      const amtMatch = sms.match(/(?:by|rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      const amountPaise = parseAmountToPaise(amtMatch?.[1]);
      if (!amountPaise) return null;

      const direction: SmsDirection = /\bcredited\b/i.test(sms) ? 'credit' : 'debit';
      const dateMatch = sms.match(/\b(?:on\s+date|on)\s+(\d{1,2}[-\s/]?[A-Za-z]{3}[-\s/]?\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})/i);
      const partyMatch = sms.match(
        /\b(?:trf\s+to|transfer\s+to|to|from)\s+([A-Za-z0-9\s.&'-]{2,60}?)(?=\s+(?:refno|ref|rrn|utr|if\s+not)|\.|$)/i
      );
      const refMatch = sms.match(/\b(?:Refno|Ref(?:\s*No)?|RRN|UTR)\s*[:#-]?\s*([A-Za-z0-9]{6,24})/i);
      const acMatch = sms.match(/a\/?c\s*[*xX]*(\d{3,4})/i);

      return {
        amountPaise,
        direction,
        accountLast4: acMatch?.[1] || null,
        spentOn: parseSmsDate(dateMatch?.[1]),
        counterparty: cleanCounterparty(partyMatch?.[1]),
        referenceNumber: refMatch?.[1] || null,
        mode: inferMode(sms),
        bankName: 'SBI',
        templateId: 'sbi-bank-alert',
      };
    },
  },

  // 4. ICICI / Axis / Kotak Bank Alert
  {
    id: 'icici-axis-kotak-alert',
    bankName: 'Bank Alert',
    match: (sms) => /\b(icici|axis|kotak)\b/i.test(sms) && /(?:rs\.?|inr|₹)\s*[\d,]+/i.test(sms),
    extract: (sms) => {
      const bankMatch = sms.match(/\b(icici|axis|kotak)\b/i);
      const bankName = bankMatch ? `${bankMatch[1].toUpperCase()} Bank` : 'Bank Alert';
      const amtMatch = sms.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      const amountPaise = parseAmountToPaise(amtMatch?.[1]);
      if (!amountPaise) return null;

      const direction: SmsDirection = /\b(credited|received|deposited)\b/i.test(sms)
        ? 'credit'
        : 'debit';
      const dateMatch = sms.match(/\bon\s+(\d{1,2}[-/][A-Za-z0-9]{2,3}[-/]\d{2,4})/i);
      const partyMatch = sms.match(
        /(?:to|at|from|info[:\s]+(?:upi\/)?)\s*([A-Za-z0-9\s.&'-]{2,60}?)(?=\s*(?:credited|debited|ref|rrn|utr|upi:|avl|;)|\.|$)/i
      );
      const refMatch = sms.match(/\b(?:UPI[:\s]*|Ref(?:\s*No)?|RRN|UTR)\s*[:#-]?\s*([A-Za-z0-9]{6,24})/i);
      const acMatch = sms.match(/(?:a\/?c|acct)\s*[*xX]*(\d{3,4})/i);

      return {
        amountPaise,
        direction,
        accountLast4: acMatch?.[1] || null,
        spentOn: parseSmsDate(dateMatch?.[1]),
        counterparty: cleanCounterparty(partyMatch?.[1]),
        referenceNumber: refMatch?.[1] || null,
        mode: inferMode(sms),
        bankName,
        templateId: 'icici-axis-kotak-alert',
      };
    },
  },

  // 5. Generic Indian Bank Debit / Credit SMS Fallback
  {
    id: 'generic-bank-sms',
    bankName: 'Bank SMS',
    match: (sms) =>
      /(?:rs\.?|inr|₹)\s*[\d,]+/i.test(sms) &&
      /\b(debited|credited|sent|received|paid|spent|withdrawn|deposited)\b/i.test(sms),
    extract: (sms) => {
      const amtMatch = sms.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      const amountPaise = parseAmountToPaise(amtMatch?.[1]);
      if (!amountPaise) return null;

      const direction: SmsDirection = /\b(credited|received|deposited)\b/i.test(sms)
        ? 'credit'
        : 'debit';
      const dateMatch = sms.match(/\bon\s+(\d{1,2}[-/][A-Za-z0-9]{2,3}[-/]\d{2,4})/i);
      const partyMatch = sms.match(
        /\b(?:to|at|from|by)\s+([A-Za-z0-9\s.&'-]{2,60}?)(?=\s+(?:on|ref|rrn|utr|avl|bal)|\.|$)/i
      );
      const refMatch = sms.match(/\b(?:RRN|UTR|Ref(?:\s*No)?\.?)\s*[:#-]?\s*([A-Za-z0-9]{6,24})/i);
      const acMatch = sms.match(/(?:a\/?c|acct|card)\s*[*xX]*(\d{3,4})/i);

      return {
        amountPaise,
        direction,
        accountLast4: acMatch?.[1] || null,
        spentOn: parseSmsDate(dateMatch?.[1]),
        counterparty: cleanCounterparty(partyMatch?.[1]),
        referenceNumber: refMatch?.[1] || null,
        mode: inferMode(sms),
        bankName: 'Bank SMS',
        templateId: 'generic-bank-sms',
      };
    },
  },
];

/**
 * Splits a pasted block of one or more SMS messages into individual SMS strings.
 */
export function splitSmsMessages(rawBlock: string): string[] {
  const trimmed = rawBlock.trim();
  if (!trimmed) return [];

  // Split by blank lines first
  const blocks = trimmed.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  const result: string[] = [];

  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) {
      result.push(block);
      continue;
    }

    // If each line contains a currency/transaction indicator, treat each line as its own SMS
    const txLineCount = lines.filter((l) => /(?:rs\.?|inr|₹)\s*[\d,]+/i.test(l)).length;
    if (txLineCount >= 2) {
      result.push(...lines);
    } else {
      result.push(lines.join(' '));
    }
  }

  return result;
}

/**
 * Runs deterministic regex extraction against the bank template registry.
 */
export function extractBankSms(sms: string): SmsExtractedFields | null {
  for (const template of BANK_SMS_TEMPLATES) {
    if (template.match(sms)) {
      const extracted = template.extract(sms);
      if (extracted) return extracted;
    }
  }
  return null;
}
