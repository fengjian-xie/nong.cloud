type MapInstance = {
  destroy: () => void
  on: (name:string, cb:(event:{latLng:Point})=>void)=>void
  setCenter:(p:Point)=>void
  setZoom:(z:number)=>void
  setBaseMap:(base:object)=>void
}
type Layer = { setGeometries:(items:object[])=>void }
type Point = { lat: number; lng: number }
type Polygon = { setGeometries: (items: { id: string; styleId?:string; paths: Point[] }[]) => void }
type Editor = { enable: () => void; disable: () => void; destroy: () => void; stop: () => void; on: (event: string, callback: (shape: { paths: Point[] }) => void) => void }
type MapSdk = {
  LatLng: new (lat: number, lng: number) => Point;
  Map: new (element: HTMLElement, options: { center: object; zoom: number }) => MapInstance;
  MultiPolygon: new (options: { map: MapInstance; geometries: object[];styles?:object }) => Polygon
  PolygonStyle:new(options:object)=>object
  MultiMarker:new(options:object)=>Layer
  MultiLabel:new(options:object)=>Layer
  LabelStyle:new(options:object)=>object
  MultiPolyline:new(options:object)=>Layer
  PolylineStyle:new(options:object)=>object
  tools: { constants: { EDITOR_ACTION: { DRAW: number } }; GeometryEditor: new (options: object) => Editor };
  geometry: { computeArea: (points: Point[]) => number; isSelfIntersect: (points: Point[]) => boolean };
}
declare global { interface Window { TMap?: MapSdk } }
let sdkPromise: Promise<MapSdk> | undefined
async function localKey() {
  if (import.meta.env.VITE_TENCENT_MAP_KEY) return import.meta.env.VITE_TENCENT_MAP_KEY
  if (import.meta.env.MODE==='production-suite') {
    const res=await fetch('/api/v1/maps/browser',{credentials:'same-origin',cache:'no-store'})
    return res.ok?(await res.json()).data?.key||'':''
  }
  if (location.hostname==='127.0.0.1' && ['4328','4330'].includes(location.port)) {
    const res=await fetch('/__xq-map',{cache:'no-store'})
    if(res.ok) return (await res.json()).key as string
  }
  return ''
}
export function loadSdk() {
  if (window.TMap) return Promise.resolve(window.TMap)
  if (sdkPromise) return sdkPromise
  sdkPromise = localKey().then(key=>new Promise<MapSdk>((resolve, reject) => {
    if (!key) { reject(new Error('地图Key尚未配置')); return }
    const script = document.createElement('script')
    const timeout = window.setTimeout(() => { script.remove(); reject(new Error('地图加载超时，请检查网络或Key域名配置')) }, 15000)
    script.src = `https://map.qq.com/api/gljs?v=1.exp&libraries=tools,geometry&key=${encodeURIComponent(key)}`
    script.async = true
    script.onload = () => { clearTimeout(timeout); if (window.TMap) resolve(window.TMap); else reject(new Error('地图服务未就绪，请检查Key权限')) }
    script.onerror = () => { clearTimeout(timeout); script.remove(); reject(new Error('地图加载失败，请检查网络')) }
    document.head.appendChild(script)
  })).catch(error => { sdkPromise = undefined; throw error })
  return sdkPromise
}

export type { Editor, MapInstance, MapSdk, Point, Polygon }
