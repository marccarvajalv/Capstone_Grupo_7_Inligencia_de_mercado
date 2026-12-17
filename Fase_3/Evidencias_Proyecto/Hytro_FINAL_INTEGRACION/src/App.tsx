import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { SplashPage } from './pages/SplashPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { HomePage } from './pages/HomePage'
import { TrainPage } from './pages/TrainPage'
import { CuffPage } from './pages/CuffPage'
import { PullupCounterPage } from './pages/PullupCounterPage'
import { GuidedExercisesPage } from './pages/GuidedExercisesPage'
import { WorkoutPage } from './pages/WorkoutPage'
import { ProgressPage } from './pages/ProgressPage'
import { SettingsPage } from './pages/SettingsPage'
import { LegalPage } from './pages/LegalPage'
import { useApp } from './store/AppContext'

function RequireOnboarded({ children }: { children: React.ReactNode }) {
  const { state } = useApp()
  if (!state.user) return <Navigate to="/" replace />
  if (!state.user.onboardingComplete) return <Navigate to="/onboarding" replace />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SplashPage />} />
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route path="/legal/:doc" element={<LegalPage />} />
      <Route
        path="/app"
        element={
          <RequireOnboarded>
            <AppShell />
          </RequireOnboarded>
        }
      >
        <Route index element={<Navigate to="home" replace />} />
        <Route path="home" element={<HomePage />} />
        <Route path="body" element={<TrainPage />} />
        <Route path="train" element={<WorkoutPage />} />
        <Route path="cuff" element={<CuffPage />} />
        <Route path="guided" element={<GuidedExercisesPage />} />
        <Route path="pullups" element={<PullupCounterPage />} />
        <Route path="pushups" element={<PullupCounterPage />} />
        <Route path="burpees" element={<PullupCounterPage />} />
        <Route path="workout" element={<Navigate to="/app/train" replace />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
