import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeAlertEvent } from '@twin/shared/mocks';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DashboardRoutes } from '../App';
import { createMockApiClient } from '../api/mock-client';
import { ExplainProvider } from '../context/ExplainContext';
import { ThemeProvider } from '../context/ThemeContext';
import { TwinProvider } from '../context/TwinContext';

describe('Alerts page, filters, acknowledge, and alarm health KPIs', () => {
  it('filters alerts and acknowledges a raised alert', async () => {
    const user = userEvent.setup();
    const baseClient = createMockApiClient({ initialScenario: 'arcing', autoTick: false });
    const seedAlerts = [
      makeAlertEvent({
        id: 'alr-1',
        level: 'critical',
        ruleId: 'dga.c2h2.critical',
        message: 'Acetylene above limit',
        raisedAt: '2026-01-15T12:55:00.000Z',
      }),
      makeAlertEvent({
        id: 'alr-2',
        level: 'warning',
        ruleId: 'thermal.hotspot.warning',
        message: 'Hot-spot over 120 C',
        raisedAt: '2026-01-15T12:50:00.000Z',
        clearedAt: '2026-01-15T12:55:00.000Z',
      }),
    ];

    let currentAlerts = [...seedAlerts];
    const client = {
      ...baseClient,
      getAlerts: async () => currentAlerts,
      ackAlert: async (alertId: string) => {
        const idx = currentAlerts.findIndex((a) => a.id === alertId);
        const updated = { ...currentAlerts[idx]!, ackedAt: '2026-01-15T12:58:00.000Z' };
        currentAlerts = currentAlerts.map((a) => (a.id === alertId ? updated : a));
        return { alert: updated };
      },
    };

    render(
      <ThemeProvider>
        <TwinProvider client={client}>
          <ExplainProvider>
            <MemoryRouter initialEntries={['/alerts']}>
              <DashboardRoutes />
            </MemoryRouter>
          </ExplainProvider>
        </TwinProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('alert-item-alr-1')).toBeInTheDocument();
    });
    expect(screen.getByTestId('alert-item-alr-2')).toBeInTheDocument();
    expect(screen.getByTestId('alarm-open-count')).toHaveTextContent('1');

    // Filter to cleared alerts only
    await user.selectOptions(screen.getByLabelText('Filter alerts by state'), 'cleared');
    expect(screen.queryByTestId('alert-item-alr-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('alert-item-alr-2')).toBeInTheDocument();

    // Reset filter to all and acknowledge alr-1
    await user.selectOptions(screen.getByLabelText('Filter alerts by state'), 'all');
    await user.click(screen.getByRole('button', { name: 'Acknowledge' }));

    await waitFor(() => {
      expect(screen.getByTestId('alert-item-alr-1')).toHaveTextContent('acknowledged');
    });
  });
});
