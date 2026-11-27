import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { TwinApiClient } from './api/types';
import { AppShell } from './components/AppShell';
import { ExplainProvider } from './context/ExplainContext';
import { ThemeProvider } from './context/ThemeContext';
import { TwinProvider } from './context/TwinContext';
import { AlertsPage } from './pages/AlertsPage';
import { GasPage } from './pages/GasPage';
import { HistoryPage } from './pages/HistoryPage';
import { OverviewPage } from './pages/OverviewPage';
import { WhatIfPage } from './pages/WhatIfPage';

export function DashboardRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/gas" element={<GasPage />} />
        <Route path="/whatif" element={<WhatIfPage />} />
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
