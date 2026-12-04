import cron, { type ScheduledTask } from 'node-cron';
import { prisma } from '../lib/prisma.js';
import { executeGroupDraw } from '../modules/draw/draw.service.js';
import { notifyUser } from '../modules/notifications/notifications.service.js';

let task: ScheduledTask | null = null;

export function startScheduler(): void {
  if (task) return;

  // Every minute: auto-draw groups whose drawAt has passed + send event reminders
  task = cron.schedule('* * * * *', () => {
    void runScheduledJobs();
  });
}

export function stopScheduler(): void {
  if (task) {
    task.stop();
    task = null;
  }
}

async function runScheduledJobs(): Promise<void> {
  const now = new Date();

  try {
    // 1. Auto-draw eligible OPEN groups
    const dueGroups = await prisma.group.findMany({
      where: {
        status: 'OPEN',
        drawAt: { lte: now },
      },
      include: {
        _count: { select: { members: true } },
      },
    });

    for (const group of dueGroups) {
      if (group._count.members < 3) continue;
      try {
        await executeGroupDraw(group.id, { isScheduled: true });
        console.info(`[Scheduler] Auto-draw completed for group ${group.id}`);
      } catch (err) {
        console.warn(`[Scheduler] Auto-draw skipped/failed for group ${group.id}:`, err);
      }
    }

    // 2. Event date reminders (3 days and 1 day before eventDate)
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const oneDayFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const groupsFor3d = await prisma.group.findMany({
      where: {
        status: 'DRAWN',
        reminder3dSent: false,
        eventDate: { lte: threeDaysFromNow, gt: oneDayFromNow },
      },
      include: { members: { select: { userId: true } } },
    });

    for (const g of groupsFor3d) {
      await prisma.group.update({ where: { id: g.id }, data: { reminder3dSent: true } });
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, {
            type: 'EVENT_REMINDER',
            title: `До вручения в «${g.title}» осталось 3 дня!`,
            body: 'Проверь статус подарка и не забудь отметить покупку или доставку в Mystery Claus.',
            linkUrl: `/groups/${g.id}`,
          }),
        ),
      );
    }

    const groupsFor1d = await prisma.group.findMany({
      where: {
        status: 'DRAWN',
        reminder1dSent: false,
        eventDate: { lte: oneDayFromNow, gt: now },
      },
      include: { members: { select: { userId: true } } },
    });

    for (const g of groupsFor1d) {
      await prisma.group.update({ where: { id: g.id }, data: { reminder1dSent: true } });
      await Promise.allSettled(
        g.members.map((m) =>
          notifyUser(m.userId, {
            type: 'EVENT_REMINDER',
            title: `Завтра день вручения в «${g.title}»! 🎄`,
            body: 'Убедись, что подарок готов к вручению или доставлен в ПВЗ!',
            linkUrl: `/groups/${g.id}`,
          }),
        ),
      );
    }
  } catch (err) {
    console.error('[Scheduler] Unexpected error:', err);
  }
}
