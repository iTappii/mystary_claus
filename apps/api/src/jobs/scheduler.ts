import cron, { type ScheduledTask } from 'node-cron';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { type BackendTranslationKey, tBackend } from '../lib/i18n.js';
import { executeGroupDraw } from '../modules/draw/draw.service.js';
import { notifyUser } from '../modules/notifications/notifications.service.js';

const SCHEDULER_ADVISORY_LOCK_ID = 84729104;

let task: ScheduledTask | null = null;
let isRunning = false;
let inFlightRun: Promise<void> | null = null;

function logScheduler(
  level: 'info' | 'warn' | 'error',
  message: string,
  extra?: Record<string, unknown>,
) {
  if (env.NODE_ENV === 'test') return;
  const stream = level === 'info' ? process.stdout : process.stderr;
  stream.write(
    `${JSON.stringify({
      level,
      service: 'Scheduler',
      message,
      ...(extra ?? {}),
      timestamp: new Date().toISOString(),
    })}\n`,
  );
}

export function startScheduler(): void {
  if (task) return;

  // Every minute: auto-draw, auto-reveal, event reminders, and expired token cleanup
  task = cron.schedule('* * * * *', () => {
    void triggerScheduledRun();
  });
}

export async function stopScheduler(): Promise<void> {
  if (task) {
    task.stop();
    task = null;
  }
  if (inFlightRun) {
    await inFlightRun.catch(() => {});
  }
}

function triggerScheduledRun(): Promise<void> {
  if (isRunning && inFlightRun) {
    return inFlightRun;
  }
  isRunning = true;
  inFlightRun = runScheduledJobs().finally(() => {
    isRunning = false;
    inFlightRun = null;
  });
  return inFlightRun;
}

type DrawFailureReason =
  | 'NOT_ENOUGH_MEMBERS'
  | 'IMPOSSIBLE_EXCLUSIONS'
  | 'ONLY_MUTUAL_PAIRS_POSSIBLE';

interface DueDrawGroup {
  id: string;
  title: string;
  organizerId: string;
  drawFailureNotifiedAt: Date | null;
  _count: { members: number };
}

interface MemberNotificationGroup {
  id: string;
  title: string;
  members: Array<{ userId: string }>;
}

interface ClaimedSchedulerWork {
  eligibleDraws: DueDrawGroup[];
  failedDrawNotifications: Array<{
    group: { id: string; title: string; organizerId: string };
    reason: DrawFailureReason;
  }>;
  claimedReveals: MemberNotificationGroup[];
  claimedEventDayReminders: MemberNotificationGroup[];
  claimedOverdueReminders: MemberNotificationGroup[];
  claimed3dReminders: MemberNotificationGroup[];
  claimed1dReminders: MemberNotificationGroup[];
}

async function sendOrganizerDrawFailureNotification(
  group: { id: string; title: string; organizerId: string },
  reason: DrawFailureReason,
): Promise<void> {
  let titleKey: BackendTranslationKey;
  let bodyKey: BackendTranslationKey;

  if (reason === 'NOT_ENOUGH_MEMBERS') {
    titleKey = 'notif.drawFailedNotEnough.title';
    bodyKey = 'notif.drawFailedNotEnough.body';
  } else if (reason === 'ONLY_MUTUAL_PAIRS_POSSIBLE') {
    titleKey = 'notif.drawFailedMutual.title';
    bodyKey = 'notif.drawFailedMutual.body';
  } else {
    titleKey = 'notif.drawFailedImpossible.title';
    bodyKey = 'notif.drawFailedImpossible.body';
  }

  await notifyUser(group.organizerId, (locale) => ({
    type: 'DRAW_FAILED',
    title: tBackend(locale, titleKey, { groupTitle: group.title }),
    body: tBackend(locale, bodyKey),
    linkUrl: `/groups/${group.id}`,
  }));
}

async function notifyOrganizerDrawFailure(
  group: { id: string; title: string; organizerId: string },
  reason: DrawFailureReason,
  now: Date,
): Promise<void> {
  const claimed = await prisma.group.updateMany({
    where: {
      id: group.id,
      status: 'OPEN',
      drawFailureNotifiedAt: null,
    },
    data: { drawFailureNotifiedAt: now },
  });

  if (claimed.count !== 1) return;

  await sendOrganizerDrawFailureNotification(group, reason);
}

async function runScheduledJobs(): Promise<void> {
  try {
    const now = new Date();
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const oneDayFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Transaction-scoped advisory lock avoids session-level lock leaks across pooled connections
    // and stays 100% compatible with PgBouncer transaction pooling. External notifications and
    // executeGroupDraw (which manages its own FOR UPDATE transaction) run after commit.
    const claimedWork = await prisma.$transaction(
      async (tx): Promise<ClaimedSchedulerWork | null> => {
        const lockRows = await tx.$queryRaw<Array<{ acquired: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${SCHEDULER_ADVISORY_LOCK_ID}) AS acquired
        `;
        if (!lockRows[0]?.acquired) {
          return null;
        }

        const eligibleDraws: DueDrawGroup[] = [];
        const failedDrawNotifications: ClaimedSchedulerWork['failedDrawNotifications'] = [];
        const claimedReveals: MemberNotificationGroup[] = [];
        const claimedEventDayReminders: MemberNotificationGroup[] = [];
        const claimedOverdueReminders: MemberNotificationGroup[] = [];
        const claimed3dReminders: MemberNotificationGroup[] = [];
        const claimed1dReminders: MemberNotificationGroup[] = [];

        // 1. Scan due OPEN groups & atomically claim < 3 members failure notifications
        const dueGroups = await tx.group.findMany({
          where: {
            status: 'OPEN',
            drawAt: { lte: now },
          },
          select: {
            id: true,
            title: true,
            organizerId: true,
            drawFailureNotifiedAt: true,
            _count: { select: { members: true } },
          },
        });

        for (const group of dueGroups) {
          if (group._count.members < 3) {
            if (group.drawFailureNotifiedAt === null) {
              const claimed = await tx.group.updateMany({
                where: {
                  id: group.id,
                  status: 'OPEN',
                  drawFailureNotifiedAt: null,
                },
                data: { drawFailureNotifiedAt: now },
              });
              if (claimed.count === 1) {
                failedDrawNotifications.push({ group, reason: 'NOT_ENOUGH_MEMBERS' });
              }
            }
            continue;
          }

          eligibleDraws.push(group);
        }

        // 2. Atomically claim auto-reveal (only when all gifts received) or event-day / overdue reminders
        const dueReveals = await tx.group.findMany({
          where: {
            status: 'DRAWN',
            eventDate: { lte: now },
          },
          include: {
            members: {
              where: { user: { isDeleted: false } },
              select: { userId: true },
            },
            assignments: {
              select: {
                id: true,
                giftReceived: true,
                giftBought: true,
                giverMember: { select: { userId: true } },
                receiverMember: { select: { userId: true } },
              },
            },
          },
        });

        for (const g of dueReveals) {
          const allGiftsReceived =
            g.assignments.length > 0 && g.assignments.every((a) => a.giftReceived);

          if (allGiftsReceived) {
            const claimed = await tx.group.updateMany({
              where: { id: g.id, status: 'DRAWN' },
              data: { status: 'REVEALED' },
            });
            if (claimed.count > 0) {
              claimedReveals.push(g);
            }
            continue;
          }

          if (g.assignments.length === 0) {
            continue;
          }

          const groupLinkUrl = `/groups/${g.id}`;

          // 2a. Event-day reminder (once per group when eventDate <= now and gifts still pending)
          if (g.members.length > 0) {
            const existingEventDayNotif = await tx.notification.findFirst({
              where: {
                type: 'EVENT_DAY_REMINDER',
                linkUrl: groupLinkUrl,
              },
              select: { id: true },
            });
            if (!existingEventDayNotif) {
              claimedEventDayReminders.push({
                id: g.id,
                title: g.title,
                members: g.members,
              });
            }
          }

          // 2b. 24h post-deadline follow-up reminder for pending members
          if (g.eventDate && g.eventDate <= oneDayAgo) {
            const existingOverdueNotif = await tx.notification.findFirst({
              where: {
                type: 'EVENT_OVERDUE_REMINDER',
                linkUrl: groupLinkUrl,
              },
              select: { id: true },
            });
            if (!existingOverdueNotif) {
              const activeUserIds = new Set(g.members.map((m) => m.userId));
              const pendingUserIds = new Set<string>();
              for (const a of g.assignments) {
                if (!a.giftReceived && activeUserIds.has(a.receiverMember.userId)) {
                  pendingUserIds.add(a.receiverMember.userId);
                }
                if (!a.giftBought && activeUserIds.has(a.giverMember.userId)) {
                  pendingUserIds.add(a.giverMember.userId);
                }
              }
              if (pendingUserIds.size > 0) {
                claimedOverdueReminders.push({
                  id: g.id,
                  title: g.title,
                  members: Array.from(pendingUserIds, (userId) => ({ userId })),
                });
              }
            }
          }
        }

        // 3. Atomically claim 3-day and 1-day event date reminders
        const groupsFor3d = await tx.group.findMany({
          where: {
            status: 'DRAWN',
            reminder3dSent: false,
            eventDate: { lte: threeDaysFromNow, gt: oneDayFromNow },
          },
          include: {
            members: {
              where: { user: { isDeleted: false } },
              select: { userId: true },
            },
          },
        });

        for (const g of groupsFor3d) {
          const claimed = await tx.group.updateMany({
            where: { id: g.id, reminder3dSent: false },
            data: { reminder3dSent: true },
          });
          if (claimed.count > 0) {
            claimed3dReminders.push(g);
          }
        }

        const groupsFor1d = await tx.group.findMany({
          where: {
            status: 'DRAWN',
            reminder1dSent: false,
            eventDate: { lte: oneDayFromNow, gt: now },
          },
          include: {
            members: {
              where: { user: { isDeleted: false } },
              select: { userId: true },
            },
          },
        });

        for (const g of groupsFor1d) {
          const claimed = await tx.group.updateMany({
            where: { id: g.id, reminder1dSent: false },
            data: { reminder1dSent: true },
          });
          if (claimed.count > 0) {
            claimed1dReminders.push(g);
          }
        }

        // 4. Prune expired TelegramAuthToken rows
        await tx.telegramAuthToken.deleteMany({
          where: { expiresAt: { lt: now } },
        });

        return {
          eligibleDraws,
          failedDrawNotifications,
          claimedReveals,
          claimedEventDayReminders,
          claimedOverdueReminders,
          claimed3dReminders,
          claimed1dReminders,
        };
      },
    );

    if (!claimedWork) {
      return;
    }

    // Dispatch < 3 members draw failure notifications after transaction commit
    for (const item of claimedWork.failedDrawNotifications) {
      await sendOrganizerDrawFailureNotification(item.group, item.reason).catch((err) => {
        logScheduler('warn', 'Failed to notify organizer of <3 members draw failure', {
          groupId: item.group.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    // Execute auto-draws outside outer transaction (executeGroupDraw uses its own FOR UPDATE tx)
    for (const group of claimedWork.eligibleDraws) {
      try {
        await executeGroupDraw(group.id, { isScheduled: true });
        logScheduler('info', 'Auto-draw completed', { groupId: group.id });
      } catch (err) {
        if (
          err instanceof AppError &&
          (err.code === 'IMPOSSIBLE_EXCLUSIONS' ||
            err.code === 'ONLY_MUTUAL_PAIRS_POSSIBLE' ||
            err.code === 'NOT_ENOUGH_MEMBERS')
        ) {
          await notifyOrganizerDrawFailure(
            group,
            err.code as DrawFailureReason,
            now,
          ).catch((notifyErr) => {
            logScheduler('warn', 'Failed to notify organizer of auto-draw failure', {
              groupId: group.id,
              error: notifyErr instanceof Error ? notifyErr.message : String(notifyErr),
            });
          });
        } else {
          logScheduler('warn', 'Auto-draw skipped/failed', {
            groupId: group.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    // Dispatch auto-reveal notifications
    for (const g of claimedWork.claimedReveals) {
      logScheduler('info', 'Auto-reveal completed', { groupId: g.id });

      const groupTitle = g.title;
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, (locale) => ({
            type: 'REVEAL_AVAILABLE',
            title: tBackend(locale, 'notif.revealAvailable.title', { groupTitle }),
            body: tBackend(locale, 'notif.revealAvailable.body'),
            linkUrl: `/groups/${g.id}?tab=reveal`,
          })),
        ),
      );
    }

    // Dispatch event-day handover reminders
    for (const g of claimedWork.claimedEventDayReminders) {
      const groupTitle = g.title;
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, (locale) => ({
            type: 'EVENT_DAY_REMINDER',
            title: tBackend(locale, 'notif.eventDay.title', { groupTitle }),
            body: tBackend(locale, 'notif.eventDay.body'),
            linkUrl: `/groups/${g.id}`,
          })),
        ),
      );
    }

    // Dispatch 24h post-deadline overdue reminders for pending members
    for (const g of claimedWork.claimedOverdueReminders) {
      const groupTitle = g.title;
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, (locale) => ({
            type: 'EVENT_OVERDUE_REMINDER',
            title: tBackend(locale, 'notif.eventOverdue.title', { groupTitle }),
            body: tBackend(locale, 'notif.eventOverdue.body'),
            linkUrl: `/groups/${g.id}`,
          })),
        ),
      );
    }

    // Dispatch 3-day event reminders
    for (const g of claimedWork.claimed3dReminders) {
      const groupTitle = g.title;
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, (locale) => ({
            type: 'EVENT_REMINDER',
            title: tBackend(locale, 'notif.reminder3d.title', { groupTitle }),
            body: tBackend(locale, 'notif.reminder3d.body'),
            linkUrl: `/groups/${g.id}`,
          })),
        ),
      );
    }

    // Dispatch 1-day event reminders
    for (const g of claimedWork.claimed1dReminders) {
      const groupTitle = g.title;
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, (locale) => ({
            type: 'EVENT_REMINDER',
            title: tBackend(locale, 'notif.reminder1d.title', { groupTitle }),
            body: tBackend(locale, 'notif.reminder1d.body'),
            linkUrl: `/groups/${g.id}`,
          })),
        ),
      );
    }
  } catch (err) {
    logScheduler('error', 'Unexpected error in scheduled job tick', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
