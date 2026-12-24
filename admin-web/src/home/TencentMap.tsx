import { useEffect, useRef, useState } from 'react'

import { loadSdk, type Editor, type MapInstance, type Point, type Polygon } from '../field/mapSdk'

export function TencentMap({ county, name }: { county: string; name: string }) {
  const container = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const editorRef = useRef<Editor | null>(null)
  const polygonRef = useRef<Polygon | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [boundary, setBoundary] = useState<Point[]>([])
  const [area, setArea] = useState(0)
  const [altitude, setAltitude] = useState('')
  const [altitudeSource, setAltitudeSource] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let cancelled = false
    let map: MapInstance | undefined
    loadSdk().then(sdk => {
      if (cancelled || !container.current) return
      map = new sdk.Map(container.current, { center: county === '350981' ? new sdk.LatLng(27.088, 119.647) : new sdk.LatLng(35.86, 104.2), zoom: county === '350981' ? 11 : 4 })
      const polygon = new sdk.MultiPolygon({ map, geometries: [] })
      const editor = new sdk.tools.GeometryEditor({ map, overlayList: [{ id: 'plot', overlay: polygon }], activeOverlayId: 'plot', actionMode: sdk.tools.constants.EDITOR_ACTION.DRAW, selectable: false })
      editor.disable()
      polygonRef.current = polygon
      editorRef.current = editor
      editor.on('draw_complete', shape => {
        const points = shape.paths
        const value = Math.abs(sdk.geometry.computeArea(points))
        if (points.length < 3 || !Number.isFinite(value) || value <= 0 || sdk.geometry.isSelfIntersect([...points, points[0]])) {
          polygon.setGeometries([]); setNotice('边界无效，请绘制至少三个点且不自相交的地块。'); return
        }
        editor.disable(); setDrawing(false)
        setBoundary(points.map(point => ({ lat: point.lat, lng: point.lng }))); setArea(value); setNotice('地块已绘制，可填写海拔并下载地块资料。')
      })
      editor.on('draw_error', () => setNotice('绘制失败，请清除后重画。'))
      setReady(true)
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : '地图暂不可用') })
    return () => { cancelled = true; editorRef.current?.destroy(); editorRef.current = null; polygonRef.current = null; map?.destroy() }
  }, [county, attempt])
  return <section aria-label={`${name}腾讯地图底图`}>
    <div className="xq-map-toolbar">
      <button type="button" disabled={!ready || drawing || boundary.length > 0} onClick={() => { editorRef.current?.enable(); setDrawing(true); setNotice('沿地块边界单击添加顶点，双击结束。') }}>开始划地块</button>
      <button type="button" disabled={!ready} onClick={() => { editorRef.current?.stop(); editorRef.current?.disable(); polygonRef.current?.setGeometries([]); setDrawing(false); setBoundary([]); setArea(0); setAltitude(''); setAltitudeSource(''); setNotice('已清除当前草稿，可重新绘制。') }}>清除 / 重画</button>
      <span>单击加点，双击闭合；面积为地图估算</span>
    </div>
    {notice && <p role="status">{notice}</p>}
    <div ref={container} style={{ height: 460, width: '100%', position: 'relative' }}/>
    {!ready && !error && <p role="status">正在加载腾讯地图…</p>}
    {error && <p role="alert">{error} <button type="button" onClick={() => { setError(''); setReady(false); setAttempt(value => value + 1) }}>重新加载</button></p>}
    {boundary.length > 0 && <div className="xq-data-view"><h4>新划地块信息</h4><p>面积：{area.toFixed(2)} 平方米 / {(area / (2000 / 3)).toFixed(2)} 亩 · 坐标系：GCJ-02</p>
      <label>海拔（米，人工填写）<input type="number" step="0.1" value={altitude} onChange={event => setAltitude(event.target.value)}/></label>
      <label>海拔来源<input value={altitudeSource} onChange={event => setAltitudeSource(event.target.value)} placeholder="例如：现场测量；未知可留空"/></label>
      <details><summary>边界经纬度（{boundary.length}个顶点）</summary><ol>{boundary.map((point, index) => <li key={index}>经度 {point.lng.toFixed(6)}，纬度 {point.lat.toFixed(6)}</li>)}</ol></details>
      <button type="button" onClick={() => {
        if (altitude !== '' && (!Number.isFinite(Number(altitude)) || !altitudeSource.trim())) { setNotice('填写海拔后请同时填写有效数值及来源。'); return }
        const record = { county, countyName: name, coordinateSystem: 'GCJ-02', boundary, areaSquareMeters: area, areaMu: area / (2000 / 3), altitudeMeters: altitude === '' ? null : Number(altitude), altitudeSource: altitudeSource.trim() || null, createdAt: new Date().toISOString() }
        const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }))
        const link = document.createElement('a'); link.href = url; link.download = `plot-${county}-${Date.now()}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
        setNotice('地块资料已下载；尚未提交到服务器。')
      }}>下载地块资料</button><p>草稿仅保留在当前页面，离开或刷新前请下载。海拔未知时留空。</p></div>}
    <p className="xq-image-note">腾讯地图底图 · {county === '350981' ? '福安市区域视图' : '全国视图，所选县域定位待接入'} · 尚未导入真实地块边界，以下业务示例不叠加到真实位置。</p>
  </section>
}
