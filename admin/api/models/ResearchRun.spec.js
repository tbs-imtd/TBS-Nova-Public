const ResearchRun = require('./ResearchRun');

describe('ResearchRun model indexes', () => {
  it('excludes null active slots from partial unique indexes', () => {
    const indexes = ResearchRun.schema.indexes();
    const userSlotIndex = indexes.find(
      ([fields]) => fields.user === 1 && fields.activeUserSlot === 1,
    );
    const orgSlotIndex = indexes.find(
      ([fields]) => fields['metadata.organizationId'] === 1 && fields.activeOrgSlot === 1,
    );

    expect(userSlotIndex?.[1]?.partialFilterExpression).toEqual({
      active: true,
      activeUserSlot: { $type: 'number' },
    });
    expect(orgSlotIndex?.[1]?.partialFilterExpression).toEqual({
      active: true,
      activeOrgSlot: { $type: 'number' },
      'metadata.organizationId': { $type: 'string' },
    });
  });
});
