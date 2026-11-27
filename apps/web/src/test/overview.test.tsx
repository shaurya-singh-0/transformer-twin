import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  makeAlertEvent,
  makeArcingReading,
  makeArcingTwinOutput,
  makeDropoutReading,
  makeUnavailableTwinOutput,
} from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { createMockApiClient } from '../api/mock-client';
import type { StreamCallbacks, TwinApiClient } from '../api/types';

describe('Overview dashboard & live SSE updates', () => {
  it('renders Simulated data banner, health gauge, KPIs, gas bars, and updates live from SSE', async () => {
    let callbacksRef: StreamCallbacks | null = null;
    const baseClient = createMockApiClient({ autoTick: false });
    const spyClient: TwinApiClient = {
      ...baseClient,
      subscribeStream(assetId, callbacks) {
        callbacksRef = callbacks;
        return baseClient.subscribeStream(assetId, callbacks);
      },
    };

    render(<App client={spyClient} />);

    expect(screen.getByText('SIMULATED DATA')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('stream-badge')).toHaveTextContent('SSE LIVE');
    });

    expect(screen.getByTestId('kpi-hotspot')).toBeInTheDocument();
    expect(screen.getByTestId('gas-row-C2H2')).toBeInTheDocument();

    // Emit an arcing tick + alert over SSE and verify every live panel updates.
    const arcingTick = {
      reading: makeArcingReading({ ts: '2026-01-15T13:15:00.000Z' }),
      output: makeArcingTwinOutput({ ts: '2026-01-15T13:15:00.000Z' }),
    };
    const criticalAlert = makeAlertEvent({
      id: 'alr-live-99',
      level: 'critical',
      ruleId: 'dga.c2h2.critical',
      message: 'Acetylene burst detected',
    });

    act(() => {
      callbacksRef?.onTick(arcingTick);
      callbacksRef?.onAlert(criticalAlert);
    });

    expect(screen.getByTestId('health-score')).toHaveTextContent('22.0');
    expect(screen.getByTestId('health-band')).toHaveTextContent('Very Poor');
    expect(screen.getByTestId('health-cap-warning')).toHaveTextContent('25');
    expect(screen.getByTestId('kpi-hotspot')).toHaveTextContent('78.8 °C');
    expect(screen.getByTestId('kpi-dga-status')).toHaveTextContent('S3 Action');
    expect(screen.getByTestId('gas-row-C2H2')).toHaveTextContent('150.0 ppm');
    expect(screen.getByTestId('alert-item-alr-live-99')).toHaveTextContent(
      'Acetylene burst detected',
    );
  });

  it('displays "Not available" with flag tooltip for null sensor/table values, never zero', async () => {
    let callbacksRef: StreamCallbacks | null = null;
    const baseClient = createMockApiClient({ autoTick: false });
    const spyClient: TwinApiClient = {
      ...baseClient,
      subscribeStream(assetId, callbacks) {
        callbacksRef = callbacks;
        return baseClient.subscribeStream(assetId, callbacks);
      },
    };

    render(<App client={spyClient} />);
    await waitFor(() => {
      expect(screen.getByTestId('kpi-topoil')).toBeInTheDocument();
    });

    act(() => {
      callbacksRef?.onTick({
        reading: makeDropoutReading({ ts: '2026-01-15T13:20:00.000Z' }),
        output: makeUnavailableTwinOutput({ ts: '2026-01-15T13:20:00.000Z' }),
      });
    });

    expect(screen.getByTestId('kpi-topoil')).toHaveTextContent('Not available');
    expect(screen.getByTestId('kpi-pd')).toHaveTextContent('Not available');
    expect(screen.getByTestId('kpi-dga-status')).toHaveTextContent('N/A');
    expect(screen.getByTestId('data-flags')).toHaveTextContent('reading.topOilC.dropout');
  });

  it('opens Explain drawer from number triggers, toggles theme, and changes scenario/speed', async () => {
    const user = userEvent.setup();
    const client = createMockApiClient({ autoTick: false });

    render(<App client={client} />);
    await waitFor(() => {
      expect(screen.getByTestId('kpi-hotspot')).toBeInTheDocument();
    });

    // Click Explain trigger on virtual hot-spot
    await user.click(screen.getByRole('button', { name: /Explain Virtual hot-spot temperature/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Explain metric' })).toBeInTheDocument();
    });
    expect(screen.getByText('thermal.hotSpotC')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close explain drawer' }));
    expect(screen.queryByRole('dialog', { name: 'Explain metric' })).not.toBeInTheDocument();

    // Toggle theme
    const beforeTheme = document.documentElement.getAttribute('data-theme');
    await user.click(screen.getByTestId('theme-toggle'));
    const afterTheme = document.documentElement.getAttribute('data-theme');
    expect(afterTheme).not.toBe(beforeTheme);

    // Switch scenario and speed
    await user.selectOptions(screen.getByLabelText('Simulation scenario'), 'arcing');
    await waitFor(() => {
      expect(screen.getByLabelText('Simulation scenario')).toHaveValue('arcing');
    });

    await user.selectOptions(screen.getByLabelText('Simulation speed'), '10');
    await waitFor(() => {
      expect(screen.getByLabelText('Simulation speed')).toHaveValue('10');
    });
  });
});
