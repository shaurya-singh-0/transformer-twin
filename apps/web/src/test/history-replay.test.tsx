import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardRoutes } from '../App';
import { createMockApiClient } from '../api/mock-client';
import { ExplainProvider } from '../context/ExplainContext';
import { ThemeProvider } from '../context/ThemeContext';
import { TwinProvider } from '../context/TwinContext';

function renderAt(path: string, client = createMockApiClient({ autoTick: false })) {
  return render(
    <ThemeProvider>
      <TwinProvider client={client}>
        <ExplainProvider>
          <MemoryRouter initialEntries={[path]}>
            <DashboardRoutes />
          </MemoryRouter>
        </ExplainProvider>
      </TwinProvider>
    </ThemeProvider>,
  );
}

describe('History & Time-Travel Replay (AT6)', () => {
  it('switches time ranges, updates replay slider across all panels, and exits replay to live', async () => {
    const user = userEvent.setup();
    const baseClient = createMockApiClient({ initialScenario: 'heatwave', autoTick: false });
    const getHistorySpy = vi.spyOn(baseClient, 'getHistory');
    const getStateSpy = vi.spyOn(baseClient, 'getState');
    const getAlertsSpy = vi.spyOn(baseClient, 'getAlerts');

    renderAt('/history', baseClient);

    await waitFor(() => {
      expect(screen.getByTestId('replay-slider')).toBeInTheDocument();
    });

    // Switch to 24 h range and verify getHistory span is 24 hours
    await user.click(screen.getByTestId('range-24h'));
    await waitFor(() => {
      const lastCall = getHistorySpy.mock.calls.at(-1);
      expect(lastCall).toBeDefined();
      const q = lastCall![1];
      const diffHours = (Date.parse(q.to) - Date.parse(q.from)) / 3_600_000;
      expect(diffHours).toBeCloseTo(24, 1);
    });

    // Step replay backward to inspect an earlier historical moment
    await user.click(screen.getByRole('button', { name: 'Step replay backward' }));

    await waitFor(() => {
      expect(screen.getByTestId('replay-banner')).toBeInTheDocument();
    });

    // Verify AT6: replay fetches state & alerts with `at` timestamp
    expect(getStateSpy.mock.calls.some((c) => c[1] !== undefined)).toBe(true);
    expect(getAlertsSpy.mock.calls.some((c) => c[1]?.at !== undefined)).toBe(true);

    // Navigate to Overview while replay is active — replay banner stays visible and shows historical state
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    expect(screen.getByTestId('replay-banner')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-hotspot')).toBeInTheDocument();

    // Exit replay back to live mode
    await user.click(screen.getByTestId('exit-replay-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('replay-banner')).not.toBeInTheDocument();
    });
  });
});
