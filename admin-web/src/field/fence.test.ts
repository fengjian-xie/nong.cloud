// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { areaOf,validate,contains,evaluate,readFence,checkTrack,saveFence,type GeoPoint,type Boundary } from './fence'
const ps=[{lat:27,lng:119},{lat:27,lng:119.001},{lat:27.001,lng:119.001},{lat:27.001,lng:119}]
const box:Boundary={boundary:ps,coordinateSystem:'GCJ-02',altitudeMeters:null,altitudeSource:'',enabled:true}
const point=(p:GeoPoint,i:number,ml:number|null=100)=>({...p,ml,at:new Date(1766600000000+i*60000).toISOString()})
afterEach(()=>localStorage.clear())
it('估算面积与绘制方向无关，顶点和边计入围栏',()=>{
  expect(validate(ps)).toBe('')
  expect(areaOf(ps)).toBeCloseTo(11042,-2)
  expect(areaOf([...ps].reverse())).toBeCloseTo(areaOf(ps),3)
  expect(contains(ps,ps[2])).toBe(true)
  expect(contains(ps,{lat:27.001,lng:119.0005})).toBe(true)
  expect(contains(ps,{lat:27.1,lng:119.1})).toBe(false)
})
it('拒绝自交、重叠、重复、非法坐标',()=>{
  expect(validate([ps[0],ps[2],ps[1],ps[3]])).toContain('自相交')
  expect(validate([...ps,ps[0]])).toContain('重复')
  expect(validate([{lat:27,lng:119.0005},...ps])).toContain('重叠')
  expect(validate([...ps,{lat:100,lng:0}])).toContain('范围')
})
it('按围栏筛除外部流量、保留缺失值、分段去重并拒绝长间隔',()=>{
  const out=point({lat:27.01,lng:119},1)
  const inside=point(ps[1],0)
  expect(evaluate(ps,[point(ps[2],2),out,inside,inside])).toMatchObject({insideCount:2,segments:2,flowLiters:.2})
  expect(evaluate(ps,[inside,point(ps[2],1,null)]).flowLiters).toBeNull()
  expect(()=>evaluate(ps,[inside,point(ps[2],11)])).toThrow(/超过/)
})
it('持久化后可重开、上报、去重、停用，拒绝使用旧边界',async()=>{
  const id='demo-plot-1', samples=[point(ps[1],0,0),point(ps[2],1,0)]
  const a=await saveFence(id,box)
  expect(await readFence(id)).toEqual(a)
  const report=()=>checkTrack(a,samples,'XQ-F01','event-1',true)
  const first=await report()
  expect(first.visit?.status).toBe('passage')
  expect((await report()).visit?.id).toBe(first.visit?.id)
  const b=await saveFence(id,{...box,enabled:false},undefined,1)
  await expect(report()).rejects.toThrow(/变更/)
  await expect(checkTrack(b,samples,'XQ-F01','event-2',false)).rejects.toThrow(/停用/)
})
it('凹多边形模拟路线从外入内再离开',async()=>{
 const {testRoute}=await import('./fence')
 const concave=[ps[0],ps[1],ps[2],{lng:119.0005,lat:27.0002},ps[3]]
 expect(testRoute(concave).map(p=>contains(concave,p))).toEqual([false,true,true,true,false])
})
