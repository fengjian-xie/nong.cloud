import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import HomeSite from './HomeSite'
import { homeMount } from './site'
import { AppErrorBoundary } from '../app/AppErrorBoundary'
import './standalone.css'
import "../brand/vi.css"

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><AppErrorBoundary><BrowserRouter basename={homeMount(location.pathname, import.meta.env.BASE_URL)}><HomeSite/></BrowserRouter></AppErrorBoundary></React.StrictMode>)
