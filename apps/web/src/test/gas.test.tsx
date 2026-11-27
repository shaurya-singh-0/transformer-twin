import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeArcingReading, makeArcingTwinOutput, makeAssetConfig } from '@twin/shared/mocks';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DashboardRoutes } from '../App';
import { createMockApiClient } from '../api/mock-client';
import { ExplainProvider } from '../context/ExplainContext';
import { ThemeProvider } from '../context/ThemeContext';
import { TwinProvider } from '../context/TwinContext';
import {
  DUVAL_SVG_ORIGIN_X,
  DUVAL_SVG_ORIGIN_Y,
  DUVAL_SVG_SIDE,
} from '../components/DuvalTriangleSvg';
import { duvalPercentages, duvalTernaryToPoint } from '../utils/dga';

describe('Gas Analysis & Duval Triangle SVG', () => {
  it('plots exact Duval coordinates, displays IEC ratios, gas table, and Explain badges', async () => {
    const user = userEvent.setup();
    const baseClient = createMockApiClient({ initialScenario: 'arcing', autoTick: false });

    // Inject an arcing tick with dual D1/D2 IEC match + D2 Duval + blank Table 2 cell
    const arcingReading = makeArcingReading({
      gas: { H2: 480, CH4: 90, C2H6: 20, C2H4: 90, C2H2: 120, CO: 300, CO2: 1500 },
    });
    const arcingOutput = makeArcingTwinOutput({
      dga: {
        overallStatus: 3,
        perGas: {
          H2: { ppm: 480, status: 3, ratePerYear: 4000 },
          CH4: { ppm: 90, status: 2, ratePerYear: 600 },
          C2H6: { ppm: 20, status: 1, ratePerYear: 100 },
          C2H4: { ppm: 90, status: 2, ratePerYear: 500 },
          C2H2: { ppm: 120, status: 3, ratePerYear: 1200 },
          CO: { ppm: 300, status: 1, ratePerYear: 800 },
          CO2: { ppm: 1500, status: 1, ratePerYear: 900 },
        },
        tdcg: 1100,
        duval: 'D2',
        iecCases: ['D1', 'D2'],
      },
    });
    const cfg = makeAssetConfig({
      params: {
        'dga.table2.CO': { value: null, source: 'blank test cell', tag: 'verified' },
      },
    });

    const client = {
      ...baseClient,
      getAsset: async () => cfg,
      getState: async () => ({ reading: arcingReading, output: arcingOutput }),
    };

    render(
      <ThemeProvider>
        <TwinProvider client={client}>
          <ExplainProvider>
            <MemoryRouter initialEntries={['/gas']}>
              <DashboardRoutes />
            </MemoryRouter>
          </ExplainProvider>
        </TwinProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('duval-current-point')).toBeInTheDocument();
    });

    // Verify Duval SVG coordinates match exact ternary projection for CH4=90, C2H4=90, C2H2=120
    const pct = duvalPercentages(90, 90, 120)!;
    const expectedPt = duvalTernaryToPoint(
      pct.ch4Pct,
      pct.c2h4Pct,
      pct.c2h2Pct,
      DUVAL_SVG_SIDE,
      DUVAL_SVG_ORIGIN_X,
      DUVAL_SVG_ORIGIN_Y,
    );
    const pointEl = screen.getByTestId('duval-current-point');
    expect(pointEl).toHaveAttribute('data-zone', 'D2');
    expect(Number(pointEl.getAttribute('data-cx'))).toBeCloseTo(expectedPt.x, 1);
    expect(Number(pointEl.getAttribute('data-cy'))).toBeCloseTo(expectedPt.y, 1);

    // Verify IEC ratios & dual D1/D2 cases
    expect(screen.getByTestId('ratio-c2h2-c2h4')).toHaveTextContent('1.333');
    expect(screen.getByTestId('gas-iec-cases')).toHaveTextContent('D1, D2');

    // Verify blank config cell renders "Not available" in gas table
    expect(screen.getByTestId('gas-table-row-CO')).toHaveTextContent('Not available');

    // Open Explain drawer for Overall DGA Status and verify verified + ours badges
    await user.click(screen.getByRole('button', { name: /Explain Overall DGA status/i }));
    await waitFor(() => {
      expect(screen.getByTestId('explain-sources')).toBeInTheDocument();
    });
    expect(screen.getByTestId('explain-sources')).toHaveTextContent('verified');
    expect(screen.getByTestId('explain-sources')).toHaveTextContent('ours');
  });
});
