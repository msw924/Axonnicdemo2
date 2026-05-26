import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { LandingPage } from "@/pages/LandingPage";
import { MonitorPage } from "@/pages/MonitorPage";
import { RecordingsPage } from "@/pages/RecordingsPage";
import { RecordingDetailPage } from "@/pages/RecordingDetailPage";
import { ModelsPage } from "@/pages/ModelsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { LabelPage } from "@/pages/LabelPage";
import { MovementMappingPage } from "@/pages/MovementMappingPage";
import { CollectPage } from "@/pages/CollectPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public landing page */}
        <Route path="/" element={<LandingPage />} />

        {/* App shell (sidebar + status bar) */}
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="/app/monitor" replace />} />
          <Route path="monitor" element={<MonitorPage />} />
          <Route path="labelling" element={<LabelPage />} />
          <Route path="recordings" element={<RecordingsPage />} />
          <Route path="recordings/:id" element={<RecordingDetailPage />} />
          <Route path="models" element={<ModelsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="mapping" element={<MovementMappingPage />} />
          <Route path="collect" element={<CollectPage />} />
          {/* Backward compat: old label page still accessible */}
          <Route path="label" element={<Navigate to="/app/labelling" replace />} />
        </Route>

        {/* Backward compat: old routes redirect into /app */}
        <Route path="/monitor" element={<Navigate to="/app/monitor" replace />} />
        <Route path="/recordings" element={<Navigate to="/app/recordings" replace />} />
        <Route path="/models" element={<Navigate to="/app/models" replace />} />
        <Route path="/settings" element={<Navigate to="/app/settings" replace />} />
        <Route path="/label" element={<Navigate to="/app/labelling" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
