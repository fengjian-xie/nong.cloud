import { useEffect, useRef, useState } from 'react'
import { Crosshair, Layers, MapPinned } from 'lucide-react'
import { centerOf, origin, rounded, validate, type GeoPoint } from './fence'
import { loadSdk, type MapSdk, type MapInstance } from './mapSdk'

function mount(sdk:MapSdk, container:HTMLDivElement, initial:GeoPoint[], click:(p:GeoPoint)=>void){
  const toMap=(p:GeoPoint)=>new sdk.LatLng(p.lat,p.lng)
  const map:MapInstance=new sdk.Map(container,{center:toMap(centerOf(initial)),zoom:initial.length?17:14})
  function fit(ps:GeoPoint[]){
    const c=centerOf(ps)
    const radius=Math.max(.00005,...ps.map(p=>Math.max(Math.abs(p.lat-c.lat),Math.abs(p.lng-c.lng))))
    map.setCenter(toMap(c));map.setZoom(ps.length?Math.min(19,Math.max(4,Math.floor(Math.log2(160/radius)))):14)
  }
  const polygon=new sdk.MultiPolygon({map,styles:{field:new sdk.PolygonStyle({color:'rgba(72,124,60,0.27)',borderColor:'#233821',borderWidth:3})},geometries:[]})
  const line=new sdk.MultiPolyline({map,styles:{edge:new sdk.PolylineStyle({color:'#233821',width:3}),track:new sdk.PolylineStyle({color:'#ce4d18',width:5,borderWidth:1,borderColor:'#fffaf0'})},geometries:[]})
  const labels=new sdk.MultiLabel({map,styles:{edge:new sdk.LabelStyle({color:'#fffdf7',size:15,strokeWidth:5,strokeColor:'#233821',backgroundColor:'#233821',padding:4,borderRadius:8}),trace:new sdk.LabelStyle({color:'#fffdf7',size:14,strokeWidth:5,strokeColor:'#b54318',backgroundColor:'#b54318',padding:4,borderRadius:8})},geometries:[]})
  map.on('click',e=>{if(e.latLng)click(rounded(e.latLng))})
  if(initial.length)fit(initial)
  return {fit,remove:()=>map.destroy(),satellite:(on:boolean)=>map.setBaseMap(on?{type:'satellite',features:['base','label']}:{type:'vector',features:['base','building2d','point','label']}),
    update(ps:GeoPoint[],track:GeoPoint[]){
      const paths=ps.map(toMap)
      polygon.setGeometries(validate(ps)?[]:[{id:'plot',styleId:'field',paths}])
      line.setGeometries([...(ps.length>1?[{id:'edge',styleId:'edge',paths}]:[]),...(track.length>1?[{id:'track',styleId:'track',paths:track.map(toMap)}]:[])])
      labels.setGeometries([...ps.map((p,i)=>({id:'p'+i,position:toMap(p),styleId:'edge',content:String(i+1)})),...track.map((p,i)=>({id:'t'+i,position:toMap(p),styleId:'trace',content:'T'+(i+1)}))])
    }}
}

type Props={points:GeoPoint[];track:GeoPoint[];add:(p:GeoPoint)=>void;focus:number;hint:string}
export function PlotMap({points,track,add,focus,hint}:Props){
  const el=useRef<HTMLDivElement>(null), instance=useRef<ReturnType<typeof mount>>()
  const [status,set]=useState('正在连接腾讯地图…'), [retry,again]=useState(0), [sat,setSat]=useState(false)
  const current=useRef({points,track,add})
  current.current={points,track,add}
  const [grid,setGrid]=useState(false)
  const [center,setCenter]=useState(origin)
  const [scale,zoom]=useState(.004)
  useEffect(()=>{
    let stop=false
    if(grid)return
    loadSdk().then(sdk=>{
      if(stop||!el.current)return
      const view=mount(sdk,el.current,current.current.points,p=>current.current.add(p))
      instance.current=view
      view.update(current.current.points,current.current.track);set('')
    }).catch(()=>{if(!stop){set('腾讯地图暂不可用，可在坐标网格中继续划界。');setGrid(true)}})
    return ()=>{stop=true;instance.current?.remove();instance.current=undefined}
  },[retry,grid])
  useEffect(()=>{instance.current?.update(points,track)},[points,track])
  useEffect(()=>{
    const ps=current.current.points
    instance.current?.fit(ps)
    setCenter(centerOf(ps))
    const c=centerOf(ps)
    zoom(ps.length?Math.max(.0002,...ps.map(p=>Math.max(Math.abs(p.lat-c.lat)*4,Math.abs(p.lng-c.lng)*2.4))):.004)
  },[focus,grid])
  function fit(){instance.current?.fit(points);setCenter(centerOf(points))}
  function xy(p:GeoPoint){return [300+600*(p.lng-center.lng)/scale,200-600*(p.lat-center.lat)/scale]}
  return <div className="gf-map">
    <div className="gf-toolbar">
      <span><MapPinned size={16}/>{grid?'坐标网格':'腾讯地图'} · GCJ-02</span>
      <button type="button" onClick={fit}><Crosshair size={15}/> 定位地块</button>
      {!grid?<button type="button" disabled={!!status} onClick={()=>{instance.current?.satellite(!sat);setSat(!sat)}}><Layers size={15}/> {sat?'标准图':'卫星图'}</button>:<>
        <button type="button" onClick={()=>zoom(scale/2)}>放大</button><button type="button" onClick={()=>zoom(scale*2)}>缩小</button></>}
    </div>
    <div className="gf-canvas" ref={el} hidden={grid}/>
    {grid&&<svg viewBox="0 0 600 400" preserveAspectRatio="none" className="gf-canvas gf-grid" role="img" aria-label="坐标网格，非地图底图" onClick={e=>{
        const b=e.currentTarget.getBoundingClientRect()
        add(rounded({lng:center.lng+((e.clientX-b.x)/b.width-.5)*scale, lat:center.lat+(.5-(e.clientY-b.y)/b.height)*scale*2/3}))
      }}>
      <polygon points={points.map(xy).join(' ')} fill="#33552a28" stroke="#233821" strokeWidth="3"/>
      <polyline points={track.map(xy).join(' ')} fill="none" stroke="#c34f20" strokeWidth="4"/>
      {[...points,...track].map((p,i)=><circle key={i} cx={xy(p)[0]} cy={xy(p)[1]} r={6} fill={i<points.length?'#233821':'#c34f20'}/>)}
    </svg>}
    {status&&<p role="status">{status} {grid&&<button type="button" onClick={()=>{setGrid(false);setSat(false);again(retry+1);set('正在连接腾讯地图…')}}>重试</button>}</p>}
    <p className="gf-help">{hint}</p>
  </div>
}
