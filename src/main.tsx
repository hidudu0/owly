import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { installDrag } from './drag.ts'
import './index.css'
import Phone from './Phone.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Phone />
  </StrictMode>,
)

installDrag()
