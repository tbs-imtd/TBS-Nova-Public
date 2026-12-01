import {
  getEffectiveM365ToolName,
  isSafeM365CalendarUrl,
  mergeM365CalendarViews,
  parseM365CalendarView,
} from '../m365Calendar';

const event = {
  id: 'event-1',
  subject: 'Budget review',
  start: { dateTime: '2026-08-26T09:00:00.0000000', timeZone: 'Eastern Standard Time' },
  end: { dateTime: '2026-08-26T10:00:00.0000000', timeZone: 'Eastern Standard Time' },
  isAllDay: false,
  isCancelled: false,
  location: { displayName: 'Room 100' },
};

describe('M365 calendar boundary parser', () => {
  it('parses classified MCP content blocks and preserves timezone data', () => {
    const output = JSON.stringify([{ type: 'text', text: JSON.stringify({ value: [event] }) }]);

    expect(
      parseM365CalendarView({
        functionName: 'classified-calendar-view',
        input: JSON.stringify({
          startDateTime: '2026-08-24T00:00:00-04:00',
          endDateTime: '2026-08-31T00:00:00-04:00',
        }),
        output,
      }),
    ).toMatchObject({
      effectiveToolName: 'classified-calendar-view',
      rangeStart: '2026-08-24T00:00:00-04:00',
      rangeEnd: '2026-08-31T00:00:00-04:00',
      timeZone: 'Eastern Standard Time',
      events: [expect.objectContaining({ id: 'event-1' })],
    });
  });

  it('recognizes direct and discovery execution tools by effective tool name', () => {
    expect(getEffectiveM365ToolName('get-calendar-view')).toBe('get-calendar-view');
    expect(getEffectiveM365ToolName('classified-calendar-view_mcp_classified-m365')).toBe(
      'classified-calendar-view',
    );
    expect(
      getEffectiveM365ToolName(
        'execute-tool',
        JSON.stringify({ tool_name: 'get-shared-calendar-view', parameters: {} }),
      ),
    ).toBe('get-shared-calendar-view');
    expect(
      parseM365CalendarView({
        functionName: 'execute-tool',
        input: JSON.stringify({
          tool_name: 'get-calendar-view',
          arguments: JSON.stringify({
            startDateTime: '2026-08-24T00:00:00Z',
            timeZone: 'Eastern Standard Time',
          }),
        }),
        output: JSON.stringify({
          data: {
            value: [
              event,
              {
                ...event,
                id: 'event-without-timezone',
                start: { dateTime: '2026-08-27T09:00:00' },
              },
              { id: 'malformed-event' },
            ],
          },
        }),
      })?.events,
    ).toHaveLength(2);
  });

  it('orders wall times without applying an unsafe browser timezone conversion', () => {
    const later = {
      ...event,
      id: 'later',
      start: { ...event.start, dateTime: '2026-08-26T13:00:00.0000000' },
      end: { ...event.end, dateTime: '2026-08-26T14:00:00.0000000' },
    };
    const view = parseM365CalendarView({
      functionName: 'list-calendar-events',
      output: JSON.stringify({ value: [later, event] }),
    });

    expect(view?.events.map(({ id }) => id)).toEqual(['event-1', 'later']);
  });

  it('merges repeated calendar calls and keeps the latest value for each event', () => {
    const updatedEvent = {
      ...event,
      subject: 'Updated planning meeting',
      start: { ...event.start, dateTime: '2026-08-27T10:00:00' },
    };
    const merged = mergeM365CalendarViews([
      {
        effectiveToolName: 'classified-calendar-view',
        events: [event],
        rangeStart: '2026-08-24T00:00:00-04:00',
        rangeEnd: '2026-08-28T00:00:00-04:00',
      },
      {
        effectiveToolName: 'classified-calendar-view',
        events: [updatedEvent],
        rangeStart: '2026-08-26T00:00:00-04:00',
        rangeEnd: '2026-08-31T00:00:00-04:00',
        timeZone: 'Eastern Standard Time',
      },
    ]);

    expect(merged).toMatchObject({
      events: [updatedEvent],
      rangeStart: '2026-08-24T00:00:00-04:00',
      rangeEnd: '2026-08-31T00:00:00-04:00',
      timeZone: 'Eastern Standard Time',
    });
  });

  it('falls back for TOON, malformed events, errors, and unrelated tools', () => {
    expect(
      parseM365CalendarView({
        functionName: 'get-calendar-view',
        output: 'value[1]{id,subject}:\nevent-1,Budget',
      }),
    ).toBeNull();
    expect(
      parseM365CalendarView({
        functionName: 'get-calendar-view',
        output: JSON.stringify({ value: [{ id: 'missing-dates' }] }),
      }),
    ).toBeNull();
    expect(
      parseM365CalendarView({
        functionName: 'get-calendar-view',
        output: JSON.stringify({ error: 'denied' }),
      }),
    ).toBeNull();
    expect(
      parseM365CalendarView({
        functionName: 'list-mail-messages',
        output: JSON.stringify({ value: [event] }),
      }),
    ).toBeNull();
  });

  it('keeps only HTTP(S) event links', () => {
    const view = parseM365CalendarView({
      functionName: 'get-calendar-view',
      output: JSON.stringify({
        value: [
          {
            ...event,
            webLink: 'javascript:alert(1)',
            onlineMeetingUrl: 'https://teams.example.test/meeting',
          },
        ],
      }),
    });

    expect(view?.events[0].webLink).toBeUndefined();
    expect(view?.events[0].onlineMeetingUrl).toBe('https://teams.example.test/meeting');
    expect(isSafeM365CalendarUrl('https://example.test/event')).toBe(true);
    expect(isSafeM365CalendarUrl('data:text/html,unsafe')).toBe(false);
  });
});
