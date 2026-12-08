import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api/client';
import TopNav from './components/TopNav';
import DashboardPage from './pages/DashboardPage';
import ContractFieldsPage from './pages/ContractFieldsPage';
import WorkspacePage from './pages/WorkspacePage';
import SystemStatusPage from './pages/SystemStatusPage';

function AppShell() {
  const location = useLocation();
  const isWorkspace = location.pathname.includes('/films/');
  const [health, setHealth] = useState(null);

  const refreshHealth = useCallback(() => {
    api
      .getHealth()
      .then(setHealth)
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  return (
    <div className={`app-shell ${isWorkspace ? 'workspace-shell' : ''}`}>
      <TopNav health={health} />
      <Routes>
        <Route path="/" element={<DashboardPage onRefreshHealth={refreshHealth} />} />
        <Route path="/projects/:projectName/fields" element={<ContractFieldsPage />} />
        <Route path="/projects/:projectName/films/:filmId" element={<WorkspacePage />} />
        <Route path="/system" element={<SystemStatusPage onRefreshHealth={refreshHealth} />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
