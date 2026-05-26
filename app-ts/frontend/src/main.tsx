import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Force light mode app-wide on bootstrap.
document.documentElement.classList.remove("dark");
window.localStorage.setItem("axonnic-theme", "light");

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
