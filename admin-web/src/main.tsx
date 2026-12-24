import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { RootApp } from './app/RootApp'
import { AppErrorBoundary } from './app/AppErrorBoundary'
import './app/styles.css'
import './app/responsive.css'
import './app/badges.css'
import './farm/farm.css'
import "./brand/vi.css"

const localWork = ['localhost','127.0.0.1','[::1]'].includes(location.hostname) && /^\/work-preview(?:\/|$)/.test(location.pathname)
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary><BrowserRouter basename={localWork ? "/work-preview" : "/"}>
      <RootApp hostname={localWork ? 'work.nong.cloud' : undefined}/>
    </BrowserRouter></AppErrorBoundary>
  </React.StrictMode>,
)
