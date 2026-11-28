import { z } from 'zod';
import { ALL_CATEGORIES } from '@/lib/constants';

export const BudgetEntrySchema = z.object({
  category: z.enum(ALL_CATEGORIES, {
    errorMap: () => ({ message: 'Invalid category' }),
  }),
  limitPaise: z
    .number()
    .int('Limit must be an integer')
    .min(0, 'Limit cannot be negative')
    .max(1_000_000_000, 'Limit cannot exceed ₹1,00,00,000'),
});

export const PutBudgetsSchema = z.union([
  // Array format: { budgets: [...] }
  z.object({
    budgets: z.array(BudgetEntrySchema).min(1, 'Budgets array cannot be empty'),
  }),
  // Single budget update format: { category: 'food', limitPaise: 500000 }
  BudgetEntrySchema,
  // Direct array: [{ category: 'food', limitPaise: 500000 }]
  z.array(BudgetEntrySchema),
]);

export type BudgetEntryInput = z.infer<typeof BudgetEntrySchema>;
