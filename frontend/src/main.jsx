import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  let updateRequested = false
  let registrationRef = null
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateRequested) window.location.reload()
  })
  window.addEventListener('expense-tracker:apply-update', () => {
    updateRequested = true
    registrationRef?.waiting?.postMessage({ type: 'SKIP_WAITING' })
  })
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((registration) => {
    registrationRef = registration
    const notifyWaiting = () => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        window.dispatchEvent(new Event('expense-tracker:update-available'))
      }
    }
    notifyWaiting()
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed') notifyWaiting()
      })
    })
    window.setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000)
  }).catch(() => {})
}

createRoot(document.getElementById('root')).render(<App />)
