import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth/AuthContext';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import { AdminLogsPage, AdminSettingsPage, AdminTabs, AdminUserPage, AdminUsersPage } from './pages/AdminPages';
import AuthPage from './pages/AuthPage';
import CalendarPage from './pages/CalendarPage';
import DashboardPage from './pages/DashboardPage';
import LaundryPage from './pages/LaundryPage';
import RuleEditorPage from './pages/RuleEditorPage';
import RulesPage, { DEFAULT_RULES } from './pages/RulesPage';
import SchedulePage from './pages/SchedulePage';
import SettingsPage from './pages/SettingsPage';
import WardrobePage from './pages/WardrobePage';

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user?.isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner className="mt-32" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="wardrobe" element={<WardrobePage />} />
        <Route path="rules" element={<RulesPage />} />
        <Route path="rules/:id" element={<RuleEditorPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="schedule" element={<SchedulePage />} />
        <Route path="laundry" element={<LaundryPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="admin" element={<RequireAdmin><AdminUsersPage /></RequireAdmin>} />
        <Route path="admin/users/:id" element={<RequireAdmin><AdminUserPage /></RequireAdmin>} />
        <Route path="admin/default-rules" element={<RequireAdmin><RulesPage key="defaults" scope={DEFAULT_RULES} tabs={<AdminTabs />} /></RequireAdmin>} />
        <Route path="admin/default-rules/:id" element={<RequireAdmin><RuleEditorPage scope={DEFAULT_RULES} /></RequireAdmin>} />
        <Route path="admin/settings" element={<RequireAdmin><AdminSettingsPage /></RequireAdmin>} />
        <Route path="admin/logs" element={<RequireAdmin><AdminLogsPage /></RequireAdmin>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
