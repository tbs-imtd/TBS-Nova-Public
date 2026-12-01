import {
  applyPublishedFinOpsPolicy,
  buildComparisonTrend,
  buildCostFlowSankey,
  buildForecast,
  formatDate,
  getFinOpsDateRange,
} from './finOpsUtils';

const createOverview = () =>
  ({
    totalSpendCAD: 250,
    budgetCAD: 999,
    budgetUtilization: 25,
  }) as Parameters<typeof applyPublishedFinOpsPolicy>[0];

describe('finOpsUtils', () => {
  it('uses only the published organization envelope for dashboard utilization', () => {
    const overview = createOverview();
    const result = applyPublishedFinOpsPolicy(overview, {
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      organizationMonthlyBudgetCAD: 1000,
      tiers: {
        plus: { monthlyBudgetCAD: 25 },
        pro: { monthlyBudgetCAD: 100 },
      },
      userOverrides: [],
      alerts: {
        thresholdsPercent: [75, 90, 100],
        forecastOverrunEnabled: true,
        recipientEmails: ['admin@example.com'],
      },
    });

    expect(result?.budgetCAD).toBe(1000);
    expect(result?.budgetUtilization).toBe(25);
  });

  it('removes analytics-service budget values when no policy is published', () => {
    const result = applyPublishedFinOpsPolicy(createOverview(), undefined);

    expect(result?.budgetCAD).toBeNull();
    expect(result?.budgetUtilization).toBeNull();
  });

  it('aligns current and comparison trend points by period index', () => {
    expect(
      buildComparisonTrend(
        [
          { date: '2026-08-01', spendCAD: 1, tokens: 100 },
          { date: '2026-08-02', spendCAD: 2, tokens: 200 },
        ],
        [{ date: '2026-07-01', spendCAD: 0.5, tokens: 50 }],
      ),
    ).toEqual([
      {
        index: 0,
        currentDate: '2026-08-01',
        currentSpendCAD: 1,
        comparisonDate: '2026-07-01',
        comparisonSpendCAD: 0.5,
      },
      {
        index: 1,
        currentDate: '2026-08-02',
        currentSpendCAD: 2,
        comparisonDate: undefined,
        comparisonSpendCAD: undefined,
      },
    ]);
  });

  it('keeps the forecast flat on weekends and federal public-service holidays', () => {
    const forecast = buildForecast(
      {
        budgetCAD: 5000,
        daysRemaining: 10,
        projectedMonthEndCAD: 27.64,
        dailyTrend: [{ date: '2026-08-17', spendCAD: 13.82, tokens: 100 }],
      },
      true,
      new Date('2026-08-17T21:00:00.000Z'),
    );
    const values = new Map(forecast.map((point) => [point.date, point.forecast]));

    expect(values.get('2026-08-21')).toBe(19.35);
    expect(values.get('2026-08-22')).toBe(19.35);
    expect(values.get('2026-08-23')).toBe(19.35);
    expect(values.get('2026-08-24')).toBe(20.73);
    expect(values.get('2026-08-31')).toBe(27.64);
  });

  it('plots the remaining fraction of the current business day', () => {
    const forecast = buildForecast(
      {
        budgetCAD: 5000,
        daysRemaining: 10.5,
        projectedMonthEndCAD: 23.05,
        dailyTrend: [{ date: '2026-08-17', spendCAD: 12, tokens: 100 }],
      },
      true,
      new Date('2026-08-17T16:00:00.000Z'),
    );

    expect(forecast).toContainEqual({
      date: '2026-08-17T21:00:00.000Z',
      forecast: 12.53,
      budget: 5000,
    });
    expect(forecast.at(-1)).toMatchObject({ date: '2026-08-31', forecast: 23.05 });
  });

  it('reaches the projection on the final business day', () => {
    const forecast = buildForecast(
      {
        budgetCAD: null,
        daysRemaining: 0.5,
        projectedMonthEndCAD: 11,
        dailyTrend: [{ date: '2026-08-31', spendCAD: 10, tokens: 100 }],
      },
      true,
      new Date('2026-08-31T16:00:00.000Z'),
    );

    expect(forecast.at(-1)).toEqual({
      date: '2026-08-31T21:00:00.000Z',
      forecast: 11,
      budget: undefined,
    });
  });

  it('anchors a sparse current-month trend at today before forecasting', () => {
    const forecast = buildForecast(
      {
        budgetCAD: 5000,
        daysRemaining: 10.5,
        projectedMonthEndCAD: 20,
        dailyTrend: [{ date: '2026-08-13', spendCAD: 10, tokens: 100 }],
      },
      true,
      new Date('2026-08-17T16:00:00.000Z'),
    );
    const forecastDates = forecast
      .filter((point) => point.forecast !== undefined)
      .map((point) => point.date);

    expect(forecast).toContainEqual({
      date: '2026-08-13',
      actual: 10,
      budget: 5000,
    });
    expect(forecast).toContainEqual({
      date: '2026-08-17',
      actual: 10,
      forecast: 10,
      budget: 5000,
    });
    expect(forecastDates[0]).toBe('2026-08-17');
    expect(forecastDates).not.toContain('2026-08-14');
    expect(forecast.at(-1)).toMatchObject({ date: '2026-08-31', forecast: 20 });
  });

  it('does not add a monthly forecast to a selected historical or rolling period', () => {
    expect(
      buildForecast(
        {
          budgetCAD: 5000,
          daysRemaining: 0,
          projectedMonthEndCAD: 27.64,
          dailyTrend: [
            { date: '2026-07-31', spendCAD: 2, tokens: 20 },
            { date: '2026-08-17', spendCAD: 3, tokens: 30 },
          ],
        },
        false,
      ),
    ).toEqual([
      { date: '2026-07-31', actual: 2, budget: 5000 },
      { date: '2026-08-17', actual: 5, budget: 5000 },
    ]);
  });

  it('builds FinOps preset boundaries in the Nova business timezone', () => {
    const now = new Date('2026-08-18T03:30:00.000Z');
    const thisMonth = getFinOpsDateRange('thisMonth', undefined, undefined, now);
    const lastMonth = getFinOpsDateRange('lastMonth', undefined, undefined, now);

    expect(thisMonth.startDate.toISOString()).toBe('2026-08-01T04:00:00.000Z');
    expect(thisMonth.endDate.toISOString()).toBe('2026-08-18T03:59:59.999Z');
    expect(lastMonth.startDate.toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(lastMonth.endDate.toISOString()).toBe('2026-08-01T03:59:59.999Z');
    expect(formatDate(thisMonth.startDate.toISOString())).toBe('Aug 1');
    expect(formatDate('2026-08-17')).toBe('Aug 17');
  });

  it('aggregates tier to workload to model links without dropping PTU token volume', () => {
    const flows = [
      {
        accountType: 'Plus',
        workload: 'Work',
        model: 'gpt-5.6-terra',
        usageType: 'billable' as const,
        spendCAD: 1.2,
        tokens: 500,
      },
      {
        accountType: 'Plus',
        workload: 'Work',
        model: 'gpt-5.6-terra',
        usageType: 'ptu' as const,
        spendCAD: 0,
        tokens: 100,
      },
    ];

    const costFlow = buildCostFlowSankey(flows, 'cost');
    const tokenFlow = buildCostFlowSankey(flows, 'tokens');

    expect(costFlow.links).toHaveLength(2);
    expect(costFlow.links.map((link) => link.value)).toEqual([1.2, 1.2]);
    expect(costFlow.links.map((link) => link.workload)).toEqual(['Work', 'Work']);
    expect(costFlow.total).toBe(1.2);
    expect(tokenFlow.links).toHaveLength(2);
    expect(tokenFlow.links.map((link) => link.value)).toEqual([600, 600]);
    expect(tokenFlow.total).toBe(600);
  });
});
