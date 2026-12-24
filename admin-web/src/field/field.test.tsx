// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { FieldDesk } from './FieldDesk'
import { execute, getVisit, listVisits, saveRule, type FieldScope } from './visits'

const owner:FieldScope={role:'farmer'}
const admin:FieldScope={role:'admin'}
const team:FieldScope={role:'team'}
const family:FieldScope={role:'family'}
const {signal}=new AbortController()
const event = { plotId:'demo-plot-1',deviceId:'XQ-F01',eventId:'sample',note:'购买线索',startedAt:'2026-08-30T05:26:00Z',endedAt:'2026-08-30T06:00:00Z',segments:1,flowLiters:1 }
const report = (eventId:string,flowLiters:number|null)=>execute(owner,{action:'report',body:{...event,eventId,flowLiters}},eventId)
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})

describe('作业线索授权、回访与留痕',()=>{
  it('未授权只有持有人可见，改派后前一负责人失去权限，撤回立即解除授权',async()=>{
    const draft=await report('test',null)
    expect(draft?.status).toBe('blocked')
    await expect(getVisit(admin,draft!.id,signal)).rejects.toThrow()
    await expect(execute(admin,{action:'consent',body:{enabled:true}},'a',draft)).rejects.toThrow()
    const pending=await execute(owner,{action:'consent',body:{enabled:true}},'a',draft)
    const assigned=await execute(admin,{action:'assign',body:{assigneeId:'team'}},'b',pending)
    expect((await getVisit(team,draft!.id,signal)).actions).toEqual(['resolve'])
    await expect(execute(owner,{action:'assign',body:{assigneeId:'family'}},'c',pending)).rejects.toThrow('已被修改')
    const next=await execute(owner,{action:'assign',body:{assigneeId:'family'}},'c',assigned)
    await expect(getVisit(team,draft!.id,signal)).rejects.toThrow()
    expect((await getVisit(family,draft!.id,signal)).assigneeId).toBe('family')
    await execute(owner,{action:'consent',body:{enabled:false}},'d',next)
    await expect(getVisit(family,draft!.id,signal)).rejects.toThrow()
    expect((await getVisit(owner,draft!.id,signal)).assigneeId).toBeNull()
  })
  it('只对授权后的同地块同设备自动指派，零出液跳过，事件重试不重复',async()=>{
    const rule={plotId:event.plotId,deviceId:event.deviceId,assigneeId:'team',enabled:true}
    const old=await report('old',null)
    const enabled=await saveRule(owner,rule,'a')
    expect((await report('old',null))?.id).toEqual(old?.id)
    await expect(report('old',4)).rejects.toThrow('原始线索不同')
    expect((await getVisit(owner,old!.id,signal)).status).toBe('blocked')
    expect((await report('zero',0))?.status).toBe('passage')
    expect((await report('unknown',null))?.status).toBe('assigned')
    expect((await listVisits(team,1,signal)).total).toBe(2)
    await expect(saveRule(owner,{...rule,enabled:false},'b')).rejects.toThrow()
    await saveRule(owner,{...rule,enabled:false},'c',enabled.version)
    expect((await report('later',1))?.status).toBe('blocked')
    expect((await listVisits(team,1,signal)).total).toBe(2)
  })
  it('示例零出液仅持有人可见，更正后才可重新授权',async()=>{
    const id='visit-demo-03'
    const row=await getVisit(owner,id,signal)
    expect(row).toMatchObject({status:'passage',consent:false,actions:['reopen']})
    await expect(getVisit(admin,id,signal)).rejects.toThrow()
    const correction=await execute(owner,{action:'reopen',body:{note:'申请核实设备读数'}},'a',row)
    const result=await execute(owner,{action:'consent',body:{enabled:true}},'b',correction)
    expect(result).toMatchObject({status:'pending',note:'申请核实设备读数',source:'manual'})
  })
  it('口述不足继续待核，人工未知归档并可更正',async()=>{
    const first=(await listVisits(team,1,signal)).items[0]
    const body={outcome:'unknown' as const,note:' 不清楚 ',products:[]}
    const open=await execute(owner,{action:'voice',body},'a',first)
    expect(open).toMatchObject({status:'assigned',note:' 不清楚 '})
    const done=await execute(team,{action:'resolve',body},'b',open)
    expect(done?.status).toBe('unknown')
    const corrected=await execute(owner,{action:'reopen',body:{note:'补充台账'}},'c',done)
    expect(corrected).toMatchObject({status:'pending',assigneeId:null})
    expect(corrected?.history.at(-1)?.action).toContain('不清楚')
    const assigned=await execute(owner,{action:'assign',body:{assigneeId:'family'}},'d',corrected)
    const visible=await getVisit(family,assigned!.id,signal)
    expect(JSON.stringify(visible.history)).not.toContain('不清楚')
  })
  it('联网写入携带身份、版本与幂等键，失败无本机回退',async()=>{
    const row=(await listVisits(team,1,signal)).items[0]
    const fetch=vi.fn(async()=>({ok:false,status:409,json:async()=>({code:409,message:'版本冲突'})}))
    vi.stubGlobal('fetch',fetch)
    const body={outcome:'unknown' as const,note:'无法确认',products:[]}
    await expect(execute({role:'team',identity:'team-id'},{action:'resolve',body},'retry',row)).rejects.toThrow('版本冲突')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/field-visits/'+row.id+'/resolve'),expect.objectContaining({
      headers:expect.objectContaining({'X-XQ-Identity':'team-id','If-Match':String(row.version),'Idempotency-Key':'retry'}),
      method:'POST',body:JSON.stringify(body),
    }))
    expect((await getVisit(team,row.id,signal)).status).toBe('assigned')
  })
  it('受托人同一桶多种产品共用加水量，跨桶分别保存',async()=>{
    render(<FieldDesk role="team"/>)
    fireEvent.click(await screen.findByRole('button',{name:'登记回访'}))
    const dialog=within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('回访原话'),{target:{value:'  按台账核实。  '}})
    fireEvent.change(dialog.getByLabelText('核实结果'),{target:{value:'recorded'}})
    fireEvent.click(dialog.getByText('同桶加一种产品'))
    fireEvent.click(dialog.getByText('再记一桶'))
    dialog.getAllByLabelText('实际加水量（L）').forEach((el,i)=>fireEvent.change(el,{target:{value:String(i+1)}}))
    dialog.getAllByLabelText('产品名称').forEach((el,i)=>fireEvent.change(el,{target:{value:'样品'+i}}))
    dialog.getAllByLabelText('实际用量').forEach((el,i)=>fireEvent.change(el,{target:{value:String(i+1)}}))
    fireEvent.click(dialog.getByText('确认归档'))
    expect(await screen.findByText('回访已归档。')).toBeTruthy()
    const result=(await listVisits(team,1,signal)).items[0]
    expect(result.products.map(p=>[p.batch,p.waterLiters])).toEqual([['1',1],['1',1],['2',2]])
    expect(result.note).toEqual('  按台账核实。  ')
  })
})
