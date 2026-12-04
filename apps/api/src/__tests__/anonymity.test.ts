import { describe, expect, it } from 'vitest';
import { serializeGroupForMember } from '../modules/groups/groups.routes.js';

describe('Group serialization anonymity guarantees', () => {
  it('never leaks assignment pairs or receiver IDs even to the organizer', () => {
    const mockGroup = {
      id: 'grp_1',
      title: 'Office Santa 2026',
      inviteCode: 'MC-9K3PQ',
      budgetAmount: 15000,
      currency: 'KZT',
      drawAt: new Date('2026-12-20T12:00:00Z'),
      eventDate: new Date('2026-12-28T12:00:00Z'),
      allowAnonymousDelivery: true,
      status: 'DRAWN',
      organizerId: 'user_org',
      createdAt: new Date('2026-12-05T00:00:00Z'),
      members: [
        {
          id: 'mem_1',
          userId: 'user_org',
          joinedAt: new Date(),
          user: { displayName: 'Организатор', avatarUrl: '🎅' },
          wishlist: { antiWishlist: null, sizes: null, notes: null, items: [{ id: 'w1' }] },
          givenAssignment: { giftBought: true },
          receivedAssignment: { giftReceived: false },
        },
        {
          id: 'mem_2',
          userId: 'user_2',
          joinedAt: new Date(),
          user: { displayName: 'Алия', avatarUrl: '🦊' },
          wishlist: { antiWishlist: 'Никаких кружек', sizes: null, notes: null, items: [] },
          givenAssignment: { giftBought: false },
          receivedAssignment: { giftReceived: true },
        },
        {
          id: 'mem_3',
          userId: 'user_3',
          joinedAt: new Date(),
          user: { displayName: 'Тимур', avatarUrl: '⛄' },
          wishlist: null,
          givenAssignment: { giftBought: true },
          receivedAssignment: { giftReceived: false },
        },
      ],
    };

    const payload = serializeGroupForMember(mockGroup, 'user_org');
    const serialized = JSON.stringify(payload);

    // Organizer flag & aggregate progress are accurate
    expect(payload.isOrganizer).toBe(true);
    expect(payload.progress).toEqual({ total: 3, bought: 2, received: 1 });

    // Strictly zero pairing keys exist anywhere in the API payload
    expect(serialized).not.toContain('receiverMemberId');
    expect(serialized).not.toContain('giverMemberId');
    expect(serialized).not.toContain('givenAssignment');
    expect(serialized).not.toContain('receivedAssignment');
    expect(serialized).not.toContain('assignmentId');
  });
});
