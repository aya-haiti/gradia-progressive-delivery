import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { STATIC } from './lib/env'
import './index.css'

// Version web : la présentation à la racine, le dashboard simulé sous /demo.
const Page = STATIC && !location.pathname.startsWith('/demo') ? lazy(() => import('./pages/landing')) : lazy(() => import('./app'))

createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}><Page /></Suspense></StrictMode>)
