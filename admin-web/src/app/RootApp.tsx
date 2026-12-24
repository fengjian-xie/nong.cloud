import { lazy, Suspense } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { isApiPreviewPath, isApiSiteHost } from '../openapi/site'
import { isHomePreviewPath, isHomeSiteHost } from '../home/site'
import { isFarmPreviewPath, isFarmSiteHost } from '../cloudfarm/site'
import { isWorkSiteHost } from '../work/site'

import { connectedMode } from '../connected/client'
const Platform = lazy(() => import('../field/Platform'))
const ApiSite = lazy(() => import('../openapi/ApiSite'))
const AdminApp = lazy(() => import('./AdminApp'))
const HomeSite = lazy(() => import('../home/HomeSite'))
const CloudFarmSite = lazy(() => import('../cloudfarm/CloudFarmSite'))
const WorkSite = lazy(() => import('../work/WorkSite'))

export function RootApp({ hostname = window.location.hostname }: { hostname?: string }) {
  const { pathname, search } = useLocation()
  if (connectedMode && pathname === '/platform' && new URLSearchParams(search).has('view')) return <Navigate to={'/'+search} replace/>
  if (['/platform','/capture','/field','/fence','/trackers','/delivery'].includes(pathname) && ['localhost','127.0.0.1','[::1]'].includes(hostname)) {
    if (connectedMode && pathname==='/field') return <Navigate to="/?view=visits" replace/>
    return <Suspense fallback={<div className="app-boot">正在打开乡桥…</div>}><Platform/></Suspense>
  }
  const standalone = import.meta.env.MODE === 'api-site' || isApiSiteHost(hostname) || isApiPreviewPath(pathname)
  const homepage = import.meta.env.MODE === 'home-site' || isHomeSiteHost(hostname) || isHomePreviewPath(pathname)
  const farm = import.meta.env.MODE === 'farm-site' || isFarmSiteHost(hostname) || isFarmPreviewPath(pathname)
  const work = import.meta.env.MODE === 'work-site' || isWorkSiteHost(hostname)
  return <Suspense fallback={<div className="app-boot">正在加载乡桥平台…</div>}>{standalone ? <ApiSite/> : work ? <WorkSite/> : farm ? <CloudFarmSite/> : homepage ? <HomeSite/> : <AdminApp/>}</Suspense>
}
