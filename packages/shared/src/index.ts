import { z } from 'zod';
import {
  isSafeAvatarUrl,
  CURRENCY_SYMBOLS,
  formatMoney,
  PRESET_AVATARS,
  DELIVERY_PROVIDERS,
  DELIVERY_PROVIDER_LABELS,
  localizeDeliveryProvider,
  VIBE_QUESTION_KEYS,
} from './constants.js';

export {
  CURRENCY_SYMBOLS,
  formatMoney,
  PRESET_AVATARS,
  DELIVERY_PROVIDERS,
  DELIVERY_PROVIDER_LABELS,
  localizeDeliveryProvider,
  isSafeAvatarUrl,
  VIBE_QUESTION_KEYS,
};
export type {
  Currency,
  GroupStatus,
  DeliveryStatus,
  SenderRole,
  Locale,
  ChatChannel,
  DeliveryProviderValue,
  DetectiveClueType,
  DetectiveMiniGameType,
  SuspectBoardStatus,
  VibeQuestionKey,
  VibeChoice,
} from './constants.js';

// --- Enums ---

export const CurrencyEnum = z.enum(['KZT', 'RUB', 'USD']);

export const GroupStatusEnum = z.enum(['OPEN', 'DRAWN', 'REVEALED']);

export const DeliveryStatusEnum = z.enum([
  'NONE',
  'PREPARING',
  'SHIPPED',
  'READY_FOR_PICKUP',
  'DELIVERED',
]);

export const SenderRoleEnum = z.enum(['GIVER', 'RECEIVER']);

export const LocaleEnum = z.enum(['ru', 'kk', 'en']);

export const ChatChannelEnum = z.enum(['recipient', 'santa']);

const AvatarUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(isSafeAvatarUrl, {
    message: 'Avatar must be an emoji, /uploads/ path, or http(s) URL',
  });

const IsoDateTimeSchema = z.string().datetime({ offset: true });

// --- Auth & Profile Schemas ---

export const RegisterSchema = z.object({
  email: z.string().trim().email('Invalid email'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  displayName: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  avatarUrl: AvatarUrlSchema.optional(),
  locale: LocaleEnum.optional(),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  avatarUrl: AvatarUrlSchema.nullable().optional(),
  locale: LocaleEnum.optional(),
});

// --- Group & Exclusion Schemas ---

export const CreateGroupSchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    budgetAmount: z.coerce.number().int().min(100).max(10_000_000),
    currency: CurrencyEnum.default('KZT'),
    drawAt: IsoDateTimeSchema,
    eventDate: IsoDateTimeSchema,
    allowAnonymousDelivery: z.boolean().default(true),
  })
  .refine((data) => new Date(data.eventDate) >= new Date(data.drawAt), {
    message: 'Event date must be on or after draw date',
    path: ['eventDate'],
  });

export const UpdateGroupSchema = z
  .object({
    title: z.string().trim().min(2).max(80).optional(),
    budgetAmount: z.coerce.number().int().min(100).max(10_000_000).optional(),
    currency: CurrencyEnum.optional(),
    drawAt: IsoDateTimeSchema.optional(),
    eventDate: IsoDateTimeSchema.optional(),
    allowAnonymousDelivery: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.drawAt && data.eventDate) {
        return new Date(data.eventDate) >= new Date(data.drawAt);
      }
      return true;
    },
    {
      message: 'Event date must be on or after draw date',
      path: ['eventDate'],
    },
  );

export const JoinGroupSchema = z.object({
  inviteCode: z.string().trim().min(4).max(20),
});

export const TriggerDrawSchema = z
  .object({
    avoidMutualPairs: z.boolean().optional().default(true),
  })
  .optional();

export const CreateExclusionSchema = z
  .object({
    fromMemberId: z.string().min(1),
    toMemberId: z.string().min(1),
    mutual: z.boolean().default(true),
  })
  .refine((data) => data.fromMemberId !== data.toMemberId, {
    message: 'Cannot exclude a member from themselves',
    path: ['toMemberId'],
  });

// --- Wishlist, Marketplace & Delivery Schemas ---

export const UpdateWishlistSchema = z.object({
  antiWishlist: z.string().max(1000).nullable().optional(),
  sizes: z.string().max(500).nullable().optional(),
  notes: z.string().max(1500).nullable().optional(),
  needsDelivery: z.boolean().optional(),
  deliveryCity: z.string().max(120).nullable().optional(),
  deliveryProvider: z.string().max(120).nullable().optional(),
  pickupPointAddress: z.string().max(300).nullable().optional(),
  pickupPointNote: z.string().max(500).nullable().optional(),
});

const HttpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(1000)
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must use http or https protocol' },
  );

export const CreateWishlistItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  comment: z.string().max(500).nullable().optional(),
  url: HttpUrlSchema.nullable().optional().or(z.literal('')),
  imageUrl: HttpUrlSchema.nullable().optional().or(z.literal('')),
  price: z.coerce.number().int().min(0).max(50_000_000).nullable().optional(),
  currency: CurrencyEnum.optional(),
  marketplace: z.string().max(40).nullable().optional(),
});

export const UpdateWishlistItemSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  comment: z.string().max(500).nullable().optional(),
  url: HttpUrlSchema.nullable().optional().or(z.literal('')),
  imageUrl: HttpUrlSchema.nullable().optional().or(z.literal('')),
  price: z.coerce.number().int().min(0).max(50_000_000).nullable().optional(),
  currency: CurrencyEnum.optional(),
  marketplace: z.string().max(40).nullable().optional(),
});

export const ParseMarketplaceUrlSchema = z.object({
  url: HttpUrlSchema,
});

export const UpdateDeliverySchema = z.object({
  deliveryStatus: DeliveryStatusEnum,
  deliveryCarrier: z.string().max(120).nullable().optional(),
  trackingCode: z.string().max(200).nullable().optional(),
  deliveryNote: z.string().max(500).nullable().optional(),
});

// --- Chat & AI Schemas ---

export const SendAnonymousMessageSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

export const SendAiMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export const ThankYouSchema = z.object({
  thankYouText: z.string().trim().min(1).max(1500),
  thankYouPhotoUrl: z
    .string()
    .max(1000)
    .refine(
      (val) => {
        if (val.startsWith('/uploads/')) {
          return !val.includes('..') && !val.includes('\\');
        }
        try {
          return new URL(val).protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'Photo URL must start with /uploads/ or https://' },
    )
    .nullable()
    .optional(),
});

// --- Detective Investigation Game Schemas ---

export const DetectiveClueTypeEnum = z.enum([
  'SANTA_NOTE',
  'AUTO_INITIAL',
  'AUTO_NAME_LENGTH',
  'AUTO_JOIN_ORDER',
]);

export const CreateDetectiveRoundSchema = z.object({
  title: z.string().trim().min(2).max(100),
  prompt: z.string().trim().min(2).max(300),
  clueType: DetectiveClueTypeEnum.default('SANTA_NOTE'),
});

export const UpdateDetectiveSettingsSchema = z.object({
  guessAttemptsLimit: z.coerce.number().int().min(1).max(10).optional(),
  guessUnlockDelayHours: z.coerce.number().int().min(0).max(168).optional(),
  guessCooldownHours: z.coerce.number().int().min(0).max(168).optional(),
});

export const SubmitDetectiveClueSchema = z.object({
  content: z.string().trim().min(2).max(400),
});

export const SubmitSantaGuessSchema = z.object({
  guessedMemberId: z.string().min(1),
});

export const DetectiveMiniGameTypeEnum = z.enum(['MEMORY', 'SAFE_LOCK', 'VIBE_QUIZ']);
export const SuspectBoardStatusEnum = z.enum(['NEUTRAL', 'SUSPECT', 'RULED_OUT']);
export const VibeChoiceEnum = z.enum(['A', 'B']);

export const VibeAnswersSchema = z.object({
  drink: VibeChoiceEnum,
  schedule: VibeChoiceEnum,
  pet: VibeChoiceEnum,
  season: VibeChoiceEnum,
  taste: VibeChoiceEnum,
});

export const CompleteDetectiveMiniGameSchema = z.object({
  gameType: z.enum(['MEMORY', 'SAFE_LOCK']),
});

export const ScratchMiniGameRewardSchema = z.object({
  gameType: DetectiveMiniGameTypeEnum,
});

export const SubmitSantaVibeSchema = z.object({
  answers: VibeAnswersSchema,
});

export const SubmitVibeGuessSchema = z.object({
  guesses: VibeAnswersSchema,
});

export const UpdateSuspectMarkSchema = z.object({
  suspectMemberId: z.string().min(1),
  status: SuspectBoardStatusEnum,
  note: z.string().trim().max(120).nullable().optional(),
});
