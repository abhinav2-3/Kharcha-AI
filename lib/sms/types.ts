import type { AnyCategory, EntryType, PaymentMode } from '@/lib/constants';

export type SmsDirection = 'debit' | 'credit';

export interface SmsExtractedFields {
  amountPaise: number;
  direction: SmsDirection;
  spentOn: string; // YYYY-MM-DD
  counterparty: string | null;
  referenceNumber: string | null;
  mode: PaymentMode;
  accountLast4?: string | null;
  bankName: string;
  templateId: string;
}

export interface BankSmsTemplate {
  id: string;
  bankName: string;
  match: (sms: string) => boolean;
  extract: (sms: string) => SmsExtractedFields | null;
}

export interface SmsParseCandidate {
  id: string;
  rawSms: string;
  matched: boolean;
  bankName: string | null;
  templateId: string | null;
  amountPaise: number | null;
  type: EntryType;
  category: AnyCategory;
  mode: PaymentMode;
  spentOn: string;
  counterparty: string | null;
  personName: string | null;
  isPossiblePerson: boolean;
  referenceNumber: string | null;
  note: string | null;
}
