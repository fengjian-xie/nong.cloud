import { describe, expect, it } from 'vitest'
import { aggregate, boundary, fixture } from './capture'
describe('背负式喷雾器轨迹归并',()=>{
  it('去除围栏外流量、重复点，归并三段乱序轨迹',()=>{
    const samples=fixture(0,0)
    const sessions=aggregate([...samples.reverse(),...samples],boundary)
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({first:120000,last:1680000,ml:12600})
    expect(sessions[0].segments.map(s=>s.length)).toEqual([4,4,4])
  })
  it('已知零流量与缺测的含义不同，长时间间隔另起记录',()=>{
    const s=aggregate([...fixture(1,0),...fixture(2,3600000)],boundary)
    expect(s.map(a=>a.ml)).toEqual([0,null])
  })
  it('拒绝同一设备时间戳互相矛盾的读数与负值',()=>{
    const t=fixture(1,0)[1]
    expect(()=>aggregate([t,{...t,ml:8}],boundary)).toThrow(/冲突/)
    expect(()=>aggregate([{...t,ml:-1}],boundary)).toThrow(/无效/)
  })
})
