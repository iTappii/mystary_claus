import 'dotenv/config';
import crypto from 'node:crypto';
import { z } from 'zod';

const ephemeralDevJwtSecret = crypto.randomBytes(32).toString('hex');

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PUBLIC_URL: z.string().default('http://localhost:5173'),
  API_PUBLIC_URL: z.string().default('http://localhost:4000'),
  DATABASE_URL: z.string().optional().default(''),
  JWT_SECRET: z.string().optional().default(''),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_BOT_USERNAME: z.string().optional().default(''),
  ADMIN_TELEGRAM_IDS: z.string().optional().default('870998666'),
  DEEPSEEK_API_KEY: z.string().optional().default(''),
  DEEPSEEK_BASE_URL: z.string().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().default('deepseek-chat'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('Mystery Claus <no-reply@mysteryclaus.app>'),
});

const raw = EnvSchema.parse(process.env);

if (raw.NODE_ENV === 'production') {
  if (!raw.JWT_SECRET || raw.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set (min 32 chars) in production');
  }
  if (!raw.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set in production');
  }
}

export const env = {
  ...raw,
  JWT_SECRET: raw.JWT_SECRET || ephemeralDevJwtSecret,
};
