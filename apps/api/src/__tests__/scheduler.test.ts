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
    members: Array<{ userId: string }>;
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
    it('atomically transitions DRAWN -> REVEALED and notifies non-deleted members with REVEAL_AVAILABLE', async () => {
      setupGroupFindMany({
        dueReveals: [
          {
            id: 'grp_reveal_1',
            title: 'New Year Party',
            members: [{ userId: 'u1' }, { userId: 'u2' }],
          },
          {
            id: 'grp_reveal_race',
            title: 'Already Revealed',
            members: [{ userId: 'u3' }],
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
