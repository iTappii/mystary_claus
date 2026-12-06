import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cronMock = vi.hoisted(() => {
  let scheduledCallback: (() => void) | null = null;
  const taskMock = { stop: vi.fn() };
  return {
    schedule: vi.fn((_expr: string, cb: () => void) => {
      scheduledCallback = cb;
      return taskMock;
    }),
    taskMock,
    getCallback: () => scheduledCallback,
    reset: () => {
      scheduledCallback = null;
      taskMock.stop.mockClear();
    },
  };
});

const prismaMock = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  group: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  notification: {
    findFirst: vi.fn(),
  },
  telegramAuthToken: {
    deleteMany: vi.fn(),
  },
}));

const executeGroupDrawMock = vi.hoisted(() => vi.fn());
const notifyUserMock = vi.hoisted(() => vi.fn());

vi.mock('node-cron', () => ({
  default: {
    schedule: cronMock.schedule,
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: prismaMock,
}));

vi.mock('../modules/draw/draw.service.js', () => ({
  executeGroupDraw: executeGroupDrawMock,
}));

vi.mock('../modules/notifications/notifications.service.js', () => ({
  notifyUser: notifyUserMock,
}));

import { AppError } from '../lib/errors.js';
import { tBackend } from '../lib/i18n.js';
import { startScheduler, stopScheduler } from '../jobs/scheduler.js';
import type { LocalizedNotifyPayloadBuilder } from '../modules/notifications/notifications.service.js';

interface GroupFindManyArgs {
  where?: {
    status?: string;
    reminder3dSent?: boolean;
    reminder1dSent?: boolean;
  };
}

interface MockScheduleData {
  dueDraws?: Array<{
    id: string;
    title: string;
    organizerId: string;
    drawFailureNotifiedAt: Date | null;
    _count: { members: number };
  }>;
  dueReveals?: Array<{
    id: string;
    title: string;
    eventDate?: Date;
    members: Array<{ userId: string }>;
    assignments: Array<{
      id: string;
      giftReceived: boolean;
      giftBought: boolean;
      giverMember: { userId: string };
      receiverMember: { userId: string };
    }>;
  }>;
  reminders3d?: Array<{
    id: string;
    title: string;
    members: Array<{ userId: string }>;
  }>;
  reminders1d?: Array<{
    id: string;
    title: string;
    members: Array<{ userId: string }>;
  }>;
}

function setupGroupFindMany(data: MockScheduleData = {}): void {
  prismaMock.group.findMany.mockImplementation(async (args?: GroupFindManyArgs) => {
    const where = args?.where;
    if (where?.status === 'OPEN') {
      return data.dueDraws ?? [];
    }
    if (where?.reminder3dSent === false) {
      return data.reminders3d ?? [];
    }
    if (where?.reminder1dSent === false) {
      return data.reminders1d ?? [];
    }
    if (where?.status === 'DRAWN') {
      return data.dueReveals ?? [];
    }
    return [];
  });
}

async function runSingleSchedulerTick(): Promise<void> {
  startScheduler();
  const callback = cronMock.getCallback();
  if (!callback) {
    throw new Error('Expected node-cron callback to be registered');
  }
  callback();
  await stopScheduler();
}

describe('Scheduler cron jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cronMock.reset();

    prismaMock.$transaction.mockImplementation(
      async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
    );
    prismaMock.$queryRaw.mockResolvedValue([{ acquired: true }]);
    setupGroupFindMany();
    prismaMock.group.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.notification.findFirst.mockResolvedValue(null);
    prismaMock.telegramAuthToken.deleteMany.mockResolvedValue({ count: 0 });
    executeGroupDrawMock.mockResolvedValue(undefined);
    notifyUserMock.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await stopScheduler();
  });

  describe('PostgreSQL advisory lock coordination', () => {
    it('uses transaction-scoped pg_try_advisory_xact_lock and skips all scheduled work when not acquired', async () => {
      prismaMock.$queryRaw.mockResolvedValueOnce([{ acquired: false }]);

      await runSingleSchedulerTick();

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      const lockSql = String(prismaMock.$queryRaw.mock.calls[0][0]);
      expect(lockSql).toContain('pg_try_advisory_xact_lock');
      expect(prismaMock.group.findMany).not.toHaveBeenCalled();
      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();
      expect(executeGroupDrawMock).not.toHaveBeenCalled();
      expect(notifyUserMock).not.toHaveBeenCalled();
      expect(prismaMock.telegramAuthToken.deleteMany).not.toHaveBeenCalled();
    });

    it('relies on transaction rollback to release xact lock and never issues session-level pg_advisory_unlock when a query throws', async () => {
      prismaMock.$queryRaw.mockResolvedValueOnce([{ acquired: true }]);
      prismaMock.group.findMany.mockRejectedValueOnce(new Error('DB transient failure'));

      await runSingleSchedulerTick();

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      const lockSql = String(prismaMock.$queryRaw.mock.calls[0][0]);
      expect(lockSql).toContain('pg_try_advisory_xact_lock');
      expect(lockSql).not.toContain('pg_advisory_unlock');
      expect(notifyUserMock).not.toHaveBeenCalled();
      expect(executeGroupDrawMock).not.toHaveBeenCalled();
    });
  });

  describe('Auto-draw execution and failure notifications', () => {
    it('runs executeGroupDraw with isScheduled: true for OPEN groups with >= 3 members', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_ready',
            title: 'Office Santa',
            organizerId: 'org_1',
            drawFailureNotifiedAt: null,
            _count: { members: 5 },
          },
        ],
      });

      await runSingleSchedulerTick();

      expect(executeGroupDrawMock).toHaveBeenCalledTimes(1);
      expect(executeGroupDrawMock).toHaveBeenCalledWith('grp_ready', { isScheduled: true });
      expect(notifyUserMock).not.toHaveBeenCalled();
    });

    it('atomically sets drawFailureNotifiedAt and notifies organizer once when OPEN group has < 3 members', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_small',
            title: 'Small Team',
            organizerId: 'org_small',
            drawFailureNotifiedAt: null,
            _count: { members: 2 },
          },
        ],
      });
      prismaMock.group.updateMany.mockResolvedValueOnce({ count: 1 });

      await runSingleSchedulerTick();

      expect(executeGroupDrawMock).not.toHaveBeenCalled();
      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'grp_small',
          status: 'OPEN',
          drawFailureNotifiedAt: null,
        },
        data: { drawFailureNotifiedAt: expect.any(Date) },
      });
      expect(notifyUserMock).toHaveBeenCalledTimes(1);
      expect(notifyUserMock).toHaveBeenCalledWith('org_small', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      const payload = builder('en');
      expect(payload).toEqual({
        type: 'DRAW_FAILED',
        title: tBackend('en', 'notif.drawFailedNotEnough.title', { groupTitle: 'Small Team' }),
        body: tBackend('en', 'notif.drawFailedNotEnough.body'),
        linkUrl: '/groups/grp_small',
      });
    });

    it('does not notify organizer for < 3 members when atomic updateMany returns count: 0', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_small_claimed',
            title: 'Already Claimed',
            organizerId: 'org_claimed',
            drawFailureNotifiedAt: null,
            _count: { members: 2 },
          },
        ],
      });
      prismaMock.group.updateMany.mockResolvedValueOnce({ count: 0 });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).toHaveBeenCalledTimes(1);
      expect(notifyUserMock).not.toHaveBeenCalled();
    });

    it('does not re-claim or re-notify when drawFailureNotifiedAt is already set', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_already_notified',
            title: 'Notified Earlier',
            organizerId: 'org_prev',
            drawFailureNotifiedAt: new Date('2026-12-01T00:00:00Z'),
            _count: { members: 1 },
          },
        ],
      });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();
      expect(notifyUserMock).not.toHaveBeenCalled();
    });

    it('atomically notifies organizer once on IMPOSSIBLE_EXCLUSIONS and skips duplicate when count is 0', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_impossible_1',
            title: 'Tight Rules',
            organizerId: 'org_imp_1',
            drawFailureNotifiedAt: null,
            _count: { members: 4 },
          },
          {
            id: 'grp_impossible_2',
            title: 'Already Notified Rules',
            organizerId: 'org_imp_2',
            drawFailureNotifiedAt: null,
            _count: { members: 4 },
          },
        ],
      });
      executeGroupDrawMock.mockRejectedValue(
        new AppError(400, 'IMPOSSIBLE_EXCLUSIONS', 'No valid assignment exists'),
      );
      prismaMock.group.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      await runSingleSchedulerTick();

      expect(executeGroupDrawMock).toHaveBeenCalledTimes(2);
      expect(prismaMock.group.updateMany).toHaveBeenCalledTimes(2);
      expect(notifyUserMock).toHaveBeenCalledTimes(1);
      expect(notifyUserMock).toHaveBeenCalledWith('org_imp_1', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('ru')).toEqual({
        type: 'DRAW_FAILED',
        title: tBackend('ru', 'notif.drawFailedImpossible.title', { groupTitle: 'Tight Rules' }),
        body: tBackend('ru', 'notif.drawFailedImpossible.body'),
        linkUrl: '/groups/grp_impossible_1',
      });
    });

    it('notifies organizer with mutual-pairs warning on ONLY_MUTUAL_PAIRS_POSSIBLE', async () => {
      setupGroupFindMany({
        dueDraws: [
          {
            id: 'grp_mutual',
            title: 'Mutual Group',
            organizerId: 'org_mut',
            drawFailureNotifiedAt: null,
            _count: { members: 4 },
          },
        ],
      });
      executeGroupDrawMock.mockRejectedValueOnce(
        new AppError(400, 'ONLY_MUTUAL_PAIRS_POSSIBLE', 'Only mutual pairs exist'),
      );
      prismaMock.group.updateMany.mockResolvedValueOnce({ count: 1 });

      await runSingleSchedulerTick();

      expect(notifyUserMock).toHaveBeenCalledTimes(1);
      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('kk')).toEqual({
        type: 'DRAW_FAILED',
        title: tBackend('kk', 'notif.drawFailedMutual.title', { groupTitle: 'Mutual Group' }),
        body: tBackend('kk', 'notif.drawFailedMutual.body'),
        linkUrl: '/groups/grp_mutual',
      });
    });
  });

  describe('Auto-reveal on eventDate <= now', () => {
    it('atomically transitions DRAWN -> REVEALED and notifies non-deleted members with REVEAL_AVAILABLE when all gifts are received', async () => {
      const pastEventDate = new Date(Date.now() - 60 * 60 * 1000);
      setupGroupFindMany({
        dueReveals: [
          {
            id: 'grp_reveal_1',
            title: 'New Year Party',
            eventDate: pastEventDate,
            members: [{ userId: 'u1' }, { userId: 'u2' }],
            assignments: [
              {
                id: 'a1',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u1' },
                receiverMember: { userId: 'u2' },
              },
              {
                id: 'a2',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u2' },
                receiverMember: { userId: 'u1' },
              },
            ],
          },
          {
            id: 'grp_reveal_race',
            title: 'Already Revealed',
            eventDate: pastEventDate,
            members: [{ userId: 'u3' }],
            assignments: [
              {
                id: 'a3',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u3' },
                receiverMember: { userId: 'u3' },
              },
            ],
          },
        ],
      });
      prismaMock.group.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_reveal_1', status: 'DRAWN' },
        data: { status: 'REVEALED' },
      });
      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_reveal_race', status: 'DRAWN' },
        data: { status: 'REVEALED' },
      });

      expect(notifyUserMock).toHaveBeenCalledTimes(2);
      expect(notifyUserMock).toHaveBeenNthCalledWith(1, 'u1', expect.any(Function));
      expect(notifyUserMock).toHaveBeenNthCalledWith(2, 'u2', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('en')).toEqual({
        type: 'REVEAL_AVAILABLE',
        title: tBackend('en', 'notif.revealAvailable.title', { groupTitle: 'New Year Party' }),
        body: tBackend('en', 'notif.revealAvailable.body'),
        linkUrl: '/groups/grp_reveal_1?tab=reveal',
      });
    });

    it('skips auto-reveal when eventDate <= now and at least one gift is not yet received', async () => {
      setupGroupFindMany({
        dueReveals: [
          {
            id: 'grp_pending_gift',
            title: 'Waiting Gifts',
            eventDate: new Date(Date.now() - 2 * 60 * 60 * 1000),
            members: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }],
            assignments: [
              {
                id: 'a1',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u1' },
                receiverMember: { userId: 'u2' },
              },
              {
                id: 'a2',
                giftBought: true,
                giftReceived: false,
                giverMember: { userId: 'u2' },
                receiverMember: { userId: 'u3' },
              },
              {
                id: 'a3',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u3' },
                receiverMember: { userId: 'u1' },
              },
            ],
          },
          {
            id: 'grp_no_assignments',
            title: 'Empty Assignments',
            eventDate: new Date(Date.now() - 2 * 60 * 60 * 1000),
            members: [{ userId: 'u4' }],
            assignments: [],
          },
        ],
      });
      // Simulate EVENT_DAY_REMINDER already sent so we isolate the auto-reveal guard
      prismaMock.notification.findFirst.mockResolvedValue({ id: 'notif_existing' });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();
      expect(notifyUserMock).not.toHaveBeenCalled();
    });
  });

  describe('Event-day and 24h overdue gift handover reminders', () => {
    it('sends EVENT_DAY_REMINDER once to all active members when eventDate <= now with pending gifts, and does not duplicate on subsequent ticks', async () => {
      const eventDateToday = new Date(Date.now() - 2 * 60 * 60 * 1000); // 2h ago (< 24h)
      setupGroupFindMany({
        dueReveals: [
          {
            id: 'grp_event_day',
            title: 'Holiday Exchange',
            eventDate: eventDateToday,
            members: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }],
            assignments: [
              {
                id: 'a1',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u1' },
                receiverMember: { userId: 'u2' },
              },
              {
                id: 'a2',
                giftBought: true,
                giftReceived: false,
                giverMember: { userId: 'u2' },
                receiverMember: { userId: 'u3' },
              },
              {
                id: 'a3',
                giftBought: false,
                giftReceived: false,
                giverMember: { userId: 'u3' },
                receiverMember: { userId: 'u1' },
              },
            ],
          },
        ],
      });

      // Tick 1: no existing EVENT_DAY_REMINDER in DB -> sends to all 3 active members
      prismaMock.notification.findFirst.mockResolvedValueOnce(null);

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.notification.findFirst).toHaveBeenCalledWith({
        where: {
          type: 'EVENT_DAY_REMINDER',
          linkUrl: '/groups/grp_event_day',
        },
        select: { id: true },
      });
      expect(notifyUserMock).toHaveBeenCalledTimes(3);
      expect(notifyUserMock).toHaveBeenNthCalledWith(1, 'u1', expect.any(Function));
      expect(notifyUserMock).toHaveBeenNthCalledWith(2, 'u2', expect.any(Function));
      expect(notifyUserMock).toHaveBeenNthCalledWith(3, 'u3', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('ru')).toEqual({
        type: 'EVENT_DAY_REMINDER',
        title: tBackend('ru', 'notif.eventDay.title', { groupTitle: 'Holiday Exchange' }),
        body: tBackend('ru', 'notif.eventDay.body'),
        linkUrl: '/groups/grp_event_day',
      });
      expect(builder('kk')).toEqual({
        type: 'EVENT_DAY_REMINDER',
        title: tBackend('kk', 'notif.eventDay.title', { groupTitle: 'Holiday Exchange' }),
        body: tBackend('kk', 'notif.eventDay.body'),
        linkUrl: '/groups/grp_event_day',
      });
      expect(builder('en')).toEqual({
        type: 'EVENT_DAY_REMINDER',
        title: tBackend('en', 'notif.eventDay.title', { groupTitle: 'Holiday Exchange' }),
        body: tBackend('en', 'notif.eventDay.body'),
        linkUrl: '/groups/grp_event_day',
      });

      // Tick 2: EVENT_DAY_REMINDER already exists -> must NOT send again
      notifyUserMock.mockClear();
      prismaMock.notification.findFirst.mockResolvedValueOnce({ id: 'notif_event_day_1' });

      await runSingleSchedulerTick();

      expect(notifyUserMock).not.toHaveBeenCalled();
    });

    it('sends EVENT_OVERDUE_REMINDER once 24h after eventDate only to deduplicated active pending members', async () => {
      const eventDateOverdue = new Date(Date.now() - 26 * 60 * 60 * 1000); // 26h ago (> 24h)
      setupGroupFindMany({
        dueReveals: [
          {
            id: 'grp_overdue',
            title: 'Late Santas',
            eventDate: eventDateOverdue,
            // u_deleted is omitted because members query filters user.isDeleted: false
            members: [{ userId: 'u_done' }, { userId: 'u_not_bought' }, { userId: 'u_not_received' }],
            assignments: [
              // u_done bought their gift AND received their gift -> should NOT be nudged
              {
                id: 'a1',
                giftBought: true,
                giftReceived: true,
                giverMember: { userId: 'u_done' },
                receiverMember: { userId: 'u_not_bought' },
              },
              // u_not_bought hasn't bought outgoing gift, and u_not_received hasn't received incoming gift
              {
                id: 'a2',
                giftBought: false,
                giftReceived: false,
                giverMember: { userId: 'u_not_bought' },
                receiverMember: { userId: 'u_not_received' },
              },
              // u_not_received ALSO hasn't bought outgoing gift -> should be deduplicated to 1 notification
              {
                id: 'a3',
                giftBought: false,
                giftReceived: true,
                giverMember: { userId: 'u_not_received' },
                receiverMember: { userId: 'u_done' },
              },
              // Deleted user still pending -> must NOT be notified
              {
                id: 'a4',
                giftBought: false,
                giftReceived: false,
                giverMember: { userId: 'u_deleted' },
                receiverMember: { userId: 'u_deleted' },
              },
            ],
          },
        ],
      });

      // Tick 1: EVENT_DAY_REMINDER already sent, EVENT_OVERDUE_REMINDER not yet sent
      prismaMock.notification.findFirst.mockImplementation(
        async (args?: { where?: { type?: string } }) => {
          if (args?.where?.type === 'EVENT_DAY_REMINDER') {
            return { id: 'notif_event_day_prev' };
          }
          return null;
        },
      );

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.notification.findFirst).toHaveBeenCalledWith({
        where: {
          type: 'EVENT_OVERDUE_REMINDER',
          linkUrl: '/groups/grp_overdue',
        },
        select: { id: true },
      });

      // Only u_not_bought and u_not_received (deduplicated, excluding u_done and u_deleted)
      expect(notifyUserMock).toHaveBeenCalledTimes(2);
      const notifiedUserIds = notifyUserMock.mock.calls.map((call) => call[0]);
      expect(notifiedUserIds).toHaveLength(2);
      expect(new Set(notifiedUserIds)).toEqual(new Set(['u_not_bought', 'u_not_received']));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('en')).toEqual({
        type: 'EVENT_OVERDUE_REMINDER',
        title: tBackend('en', 'notif.eventOverdue.title', { groupTitle: 'Late Santas' }),
        body: tBackend('en', 'notif.eventOverdue.body'),
        linkUrl: '/groups/grp_overdue',
      });
      expect(builder('ru')).toEqual({
        type: 'EVENT_OVERDUE_REMINDER',
        title: tBackend('ru', 'notif.eventOverdue.title', { groupTitle: 'Late Santas' }),
        body: tBackend('ru', 'notif.eventOverdue.body'),
        linkUrl: '/groups/grp_overdue',
      });
      expect(builder('kk')).toEqual({
        type: 'EVENT_OVERDUE_REMINDER',
        title: tBackend('kk', 'notif.eventOverdue.title', { groupTitle: 'Late Santas' }),
        body: tBackend('kk', 'notif.eventOverdue.body'),
        linkUrl: '/groups/grp_overdue',
      });

      // Tick 2: both reminders already exist -> must NOT duplicate
      notifyUserMock.mockClear();
      prismaMock.notification.findFirst.mockResolvedValue({ id: 'notif_already_sent' });

      await runSingleSchedulerTick();

      expect(notifyUserMock).not.toHaveBeenCalled();
    });
  });

  describe('3-day and 1-day event reminders', () => {
    it('atomically claims reminder3dSent: false -> true and skips notifications if count === 0', async () => {
      setupGroupFindMany({
        reminders3d: [
          {
            id: 'grp_3d_ok',
            title: 'Winter Friends',
            members: [{ userId: 'u_a' }, { userId: 'u_b' }],
          },
          {
            id: 'grp_3d_skip',
            title: 'Race Group',
            members: [{ userId: 'u_c' }],
          },
        ],
      });
      prismaMock.group.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_3d_ok', reminder3dSent: false },
        data: { reminder3dSent: true },
      });
      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_3d_skip', reminder3dSent: false },
        data: { reminder3dSent: true },
      });

      expect(notifyUserMock).toHaveBeenCalledTimes(2);
      expect(notifyUserMock).toHaveBeenNthCalledWith(1, 'u_a', expect.any(Function));
      expect(notifyUserMock).toHaveBeenNthCalledWith(2, 'u_b', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('ru')).toEqual({
        type: 'EVENT_REMINDER',
        title: tBackend('ru', 'notif.reminder3d.title', { groupTitle: 'Winter Friends' }),
        body: tBackend('ru', 'notif.reminder3d.body'),
        linkUrl: '/groups/grp_3d_ok',
      });
    });

    it('atomically claims reminder1dSent: false -> true and skips notifications if count === 0', async () => {
      setupGroupFindMany({
        reminders1d: [
          {
            id: 'grp_1d_ok',
            title: 'Tomorrow Exchange',
            members: [{ userId: 'u_x' }],
          },
          {
            id: 'grp_1d_skip',
            title: 'Already Sent',
            members: [{ userId: 'u_y' }],
          },
        ],
      });
      prismaMock.group.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });

      await runSingleSchedulerTick();

      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_1d_ok', reminder1dSent: false },
        data: { reminder1dSent: true },
      });
      expect(prismaMock.group.updateMany).toHaveBeenCalledWith({
        where: { id: 'grp_1d_skip', reminder1dSent: false },
        data: { reminder1dSent: true },
      });

      expect(notifyUserMock).toHaveBeenCalledTimes(1);
      expect(notifyUserMock).toHaveBeenCalledWith('u_x', expect.any(Function));

      const builder = notifyUserMock.mock.calls[0][1] as LocalizedNotifyPayloadBuilder;
      expect(builder('kk')).toEqual({
        type: 'EVENT_REMINDER',
        title: tBackend('kk', 'notif.reminder1d.title', { groupTitle: 'Tomorrow Exchange' }),
        body: tBackend('kk', 'notif.reminder1d.body'),
        linkUrl: '/groups/grp_1d_ok',
      });
    });
  });

  describe('Expired TelegramAuthToken cleanup', () => {
    it('deletes expired tokens with expiresAt < now', async () => {
      await runSingleSchedulerTick();

      expect(prismaMock.telegramAuthToken.deleteMany).toHaveBeenCalledTimes(1);
      expect(prismaMock.telegramAuthToken.deleteMany).toHaveBeenCalledWith({
        where: {
          expiresAt: { lt: expect.any(Date) },
        },
      });
    });
  });
});
