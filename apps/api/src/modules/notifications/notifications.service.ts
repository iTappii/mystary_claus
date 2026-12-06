import nodemailer from 'nodemailer';
import { InlineKeyboard } from 'grammy';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { emitToUser } from '../../lib/socket.js';
import { getBot } from '../../bot/index.js';
import { type BackendLocale, normalizeLocale, tBackend } from '../../lib/i18n.js';

export interface NotifyPayload {
  type: string;
  title: string;
  body: string;
  linkUrl?: string;
}

export type LocalizedNotifyPayloadBuilder = (locale: BackendLocale) => NotifyPayload;

export interface NotificationLogger {
  warn(context: Record<string, unknown>, message: string): void;
}

const defaultLogger: NotificationLogger = {
  warn(context, message) {
    if (env.NODE_ENV === 'test') return;
    process.stderr.write(
      `${JSON.stringify({
        level: 'warn',
        service: 'NotificationService',
        message,
        ...context,
        timestamp: new Date().toISOString(),
      })}\n`,
    );
  },
};

let activeLogger: NotificationLogger = defaultLogger;

export function setNotificationLogger(logger: NotificationLogger): void {
  activeLogger = logger;
}

let mailTransporter: nodemailer.Transporter | null = null;

function getMailTransporter(): nodemailer.Transporter | null {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    return null;
  }
  if (!mailTransporter) {
    mailTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return mailTransporter;
}

export function closeMailer(): void {
  if (mailTransporter) {
    mailTransporter.close();
    mailTransporter = null;
  }
}

/**
 * 3-channel Notification Dispatcher:
 *  1) Always creates DB Notification + real-time Socket.IO event (bell + toast)
 *  2) Primary push: Telegram bot message if user has telegramChatId linked
 *  3) Email fallback: SMTP email if Telegram is not linked and email + SMTP are configured
 *
 * Accepts either a plain NotifyPayload or a locale-aware builder `(locale) => NotifyPayload`.
 */
export async function notifyUser(
  userId: string,
  payloadOrBuilder: NotifyPayload | LocalizedNotifyPayloadBuilder,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.isDeleted) return;

  const locale = normalizeLocale(user.locale);
  const payload =
    typeof payloadOrBuilder === 'function' ? payloadOrBuilder(locale) : payloadOrBuilder;

  const notification = await prisma.notification.create({
    data: {
      userId,
      type: payload.type,
      title: payload.title,
      body: payload.body,
      linkUrl: payload.linkUrl ?? null,
    },
  });

  // 1) In-App real-time notification via Socket.IO
  emitToUser(userId, 'notification:new', {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    linkUrl: notification.linkUrl,
    isRead: notification.isRead,
    createdAt: notification.createdAt.toISOString(),
  });

  const renderExternalUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, '');
  const primaryAppUrl =
    renderExternalUrl && renderExternalUrl.startsWith('https://')
      ? renderExternalUrl
      : env.APP_PUBLIC_URL.split(',')[0].trim().replace(/\/$/, '');
  const fullUrl = payload.linkUrl ? `${primaryAppUrl}${payload.linkUrl}` : primaryAppUrl;

  // 2) Telegram Bot Push (preferred channel)
  const bot = getBot();
  if (bot && user.telegramChatId) {
    try {
      const buttonLabel = tBackend(locale, 'app.openButton');
      const keyboard = new InlineKeyboard();
      if (fullUrl.startsWith('https://')) {
        keyboard.webApp(buttonLabel, fullUrl);
      } else {
        keyboard.url(buttonLabel, fullUrl);
      }

      await bot.api.sendMessage(
        user.telegramChatId,
        `🎄 <b>${escapeHtml(payload.title)}</b>\n\n${escapeHtml(payload.body)}`,
        {
          parse_mode: 'HTML',
          reply_markup: keyboard,
        },
      );
      return;
    } catch (err) {
      activeLogger.warn(
        {
          userId,
          channel: 'telegram',
          type: payload.type,
          error: err instanceof Error ? err.message : String(err),
        },
        'Failed to send Telegram notification',
      );
    }
  }

  // 3) Email fallback for users without Telegram linked
  const transporter = getMailTransporter();
  if (transporter && user.email) {
    try {
      const ctaLabel = tBackend(locale, 'email.openButton');
      await transporter.sendMail({
        from: env.SMTP_FROM,
        to: user.email,
        subject: `🎅 ${payload.title} — Mystery Claus`,
        html: `
          <div style="font-family:Inter,Arial,sans-serif;background:#0B1622;color:#E8F1F8;padding:24px;border-radius:16px;">
            <h2 style="color:#F5C451;margin:0 0 12px;">🎅 ${escapeHtml(payload.title)}</h2>
            <p style="line-height:1.5;margin:0 0 20px;">${escapeHtml(payload.body)}</p>
            <a href="${escapeHtml(fullUrl)}" style="display:inline-block;background:#E63946;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;">
              ${escapeHtml(ctaLabel)}
            </a>
          </div>
        `,
      });
    } catch (err) {
      activeLogger.warn(
        {
          userId,
          channel: 'email',
          type: payload.type,
          error: err instanceof Error ? err.message : String(err),
        },
        'Failed to send email notification',
      );
    }
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
