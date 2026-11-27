import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardRoutes } from '../App';
import { createMockApiClient } from '../api/mock-client';
import { ExplainProvider } from '../context/ExplainContext';
import { ThemeProvider } from '../context/ThemeContext';
import { TwinProvider } from '../context/TwinContext';

describe('What-If Simulator page (AT7)', () => {
  it('runs spec 9.2 preset (K=1.2, 30 °C, 20 h), shows ~127.5 °C steady hot-spot, headroom, and assumptions', async () => {
    const user = userEvent.setup();
    const client = createMockApiClient({ autoTick: false });
    const runWhatIfSpy = vi.spyOn(client, 'runWhatIf');

    render(
      <ThemeProvider>
        <TwinProvider client={client}>
          <ExplainProvider>
            <MemoryRouter initialEntries={['/whatif']}>
              <DashboardRoutes />
            </MemoryRouter>
          </ExplainProvider>
        </TwinProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('whatif-steady-hotspot')).not.toHaveTextContent('—');
    });

    await user.click(screen.getByTestId('whatif-preset-at7'));

    await waitFor(() => {
      const lastCall = runWhatIfSpy.mock.calls.at(-1);
      expect(lastCall?.[1]).toEqual({ loadK: 1.2, ambientC: 30, durationMin: 1200 });
    });

    await waitFor(() => {
      expect(screen.getByTestId('whatif-steady-hotspot')).toHaveTextContent('127.5 °C');
    });
    expect(screen.getByTestId('whatif-steady-faa')).toHaveTextContent('5.54×');
    expect(screen.getByTestId('whatif-headroom')).toHaveTextContent('1.13 pu');
    expect(screen.getByTestId('whatif-assumptions')).toHaveTextContent('Constant forcing');
    expect(screen.getByTestId('whatif-assumptions')).toHaveTextContent('ours');
  });
});
