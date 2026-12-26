import { MotionConfig } from 'framer-motion'
import { Tooltip } from 'radix-ui'
import { useEffect } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Toaster } from 'sonner'
import { ConfirmDialog } from './components/confirm'
import { Layout } from './components/layout'
import { connect, loadConfig, STATIC, useStore } from './lib/store'
import Architecture from './pages/architecture'
import BlueGreen from './pages/blue-green'
import Canary from './pages/canary'
import Events from './pages/events'
import Faults from './pages/faults'
import Logs from './pages/logs'
import Overview from './pages/overview'
import Performance from './pages/performance'
import Pods from './pages/pods'
import Traffic from './pages/traffic'

export default function App() {
  useEffect(() => { loadConfig(); connect(useStore.getState().mode) }, [])
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider delayDuration={250}>
        <BrowserRouter basename={STATIC ? '/demo' : undefined}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Overview />} />
              <Route path="architecture" element={<Architecture />} />
              <Route path="performances" element={<Performance />} />
              <Route path="pods" element={<Pods />} />
              <Route path="canary" element={<Canary />} />
              <Route path="blue-green" element={<BlueGreen />} />
              <Route path="trafic" element={<Traffic />} />
              <Route path="pannes" element={<Faults />} />
              <Route path="evenements" element={<Events />} />
              <Route path="logs" element={<Logs />} />
              <Route path="*" element={<p>Cette page n’existe pas. <Link className="font-semibold text-royal" to="/">Revenir à la vue d’ensemble</Link></p>} />
            </Route>
          </Routes>
        </BrowserRouter>
        <ConfirmDialog />
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: 'inherit', borderRadius: 14 } }} />
      </Tooltip.Provider>
    </MotionConfig>
  )
}
