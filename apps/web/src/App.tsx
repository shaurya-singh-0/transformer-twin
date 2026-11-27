import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { TwinApiClient } from './api/types';
import { AppShell } from './components/AppShell';
import { ExplainProvider } from './context/ExplainContext';
import { ThemeProvider } from './context/ThemeContext';
import { TwinProvider } from './context/TwinContext';
import { AlertsPage } from './pages/AlertsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlaceholderPage } from './pages/PlaceholderPage';

export function DashboardRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route
          path="/history"
          element={
            <PlaceholderPage
              title="History & Replay"
              description="Multi-series range viewer (2 h, 8 h, 24 h, 7 d) and as-of time replay slider."
            />
          }
        />
        <Route
          path="/gas"
          element={
            <PlaceholderPage
              title="Gas Analysis & Duval Triangle"
              description="Detailed C57.104 gas rates, custom SVG Duval Triangle 1 with trajectory trail, and IEC 60599 ratios."
            />
          }
        />
        <Route
          path="/whatif"
          element={
            <PlaceholderPage
              title="What-If Load Simulator"
              description="Interactive load (K) and ambient temperature projections, loading headroom, and RUL impact."
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App({ client }: { client?: TwinApiClient }) {
  return (
    <ThemeProvider>
      <TwinProvider client={client}>
        <ExplainProvider>
          <BrowserRouter>
            <DashboardRoutes />
          </BrowserRouter>
        </ExplainProvider>
      </TwinProvider>
    </ThemeProvider>
  );
}

export default App;
