import mongoose, { Document, Model, Schema } from 'mongoose';
import { ALL_CATEGORIES } from '@/lib/constants';

export interface IBudget extends Document {
  userId: string;
  category: string;
  limitPaise: number; // Positive integer in paise.
  createdAt: Date;
  updatedAt: Date;
}

const BudgetSchema = new Schema<IBudget>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    category: {
      type: String,
      required: true,
      enum: ALL_CATEGORIES,
      trim: true,
    },
    limitPaise: {
      type: Number,
      required: true,
      min: 0,
      max: 1_000_000_000, // 1 Crore limit sanity cap
    },
  },
  {
    timestamps: true,
  }
);

// Compound unique index ensuring one budget cap per user per category
BudgetSchema.index({ userId: 1, category: 1 }, { unique: true });

export const Budget: Model<IBudget> =
  mongoose.models.Budget || mongoose.model<IBudget>('Budget', BudgetSchema);
export default Budget;
