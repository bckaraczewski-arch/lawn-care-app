import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// GitHub Pages can't open a deep link into the real app, such as an invite, by itself. The deploy's
// 404 page sends it here as ?to=/invite/..., keeping any login details after the #.
const to = new URLSearchParams(location.search).get('to')
if (to?.startsWith('/')) history.replaceState(null, '', import.meta.env.BASE_URL + to.replace(/^\/+/, '') + location.hash)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
