// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { VisitRole } from './visits'
import ConnectedWorkspace from '../connected/ConnectedWorkspace'
import { FieldDesk } from './FieldDesk'

vi.mock('./PlotFenceView',()=>({
  PlotFenceView:({identity,plotId,back,close}:{identity?:string;plotId?:string;back:string;close:()=>void})=>
    <div><p>{identity||'demo'} / {plotId||'all'}</p><button onClick={close}>{back}</button></div>,
}))

afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})

function workspace(role:string, path:string, denied=false) {
  const identity={id:'test-user',role,label:'身份',org:'测试',centerName:'中心'}
  const me={identities:[identity],activeIdentityId:identity.id,user:{name:'测试'},permissions:['plots.read','center.manage']}
  const plot={id:'plot-test-1',name:'测试果园',status:'verified',version:1}
  const fetch=vi.fn(async(url:string,options:RequestInit)=>{
    const path=new URL(url,'https://example.invalid').pathname
    const detail=path.endsWith('/plots/'+plot.id)
    if (detail||path.endsWith('/plots')) expect(options.headers).toMatchObject({'X-XQ-Identity':identity.id})
    if(denied&&detail) return {ok:false,status:404,json:async()=>({message:'无权读取该地块'})}
    const data=path.endsWith('/users/me')?me:detail?plot:{items:[plot],page:1,size:20,total:1,hasNext:false}
    return {ok:true,status:200,json:async()=>({code:0,data})}
  })
  vi.stubGlobal('fetch',fetch)
  render(<MemoryRouter initialEntries={[path]}><ConnectedWorkspace/></MemoryRouter>)
  return fetch
}

describe('地块入口隔离',()=>{
  it.each(['farmer','cooperative','center_admin'])('联网 %s 从列表、详情进入围栏，始终携带身份和地块',async(role)=>{
    workspace(role,'/plots')
    await screen.findByText('测试果园')
    fireEvent.click(screen.getByRole('button',{name:'电子围栏'}))
    expect(await screen.findByText('test-user / plot-test-1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'返回地块详情'}))
    expect(await screen.findByRole('heading',{name:'地块详情'})).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'电子围栏'}))
    expect(await screen.findByText('test-user / plot-test-1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'返回地块详情'}))
    fireEvent.click(await screen.findByRole('button',{name:'返回地块档案'}))
    fireEvent.click(await screen.findByRole('button',{name:'地块围栏'}))
    expect(await screen.findByText('test-user / all')).toBeTruthy()
  })
  it.each(['family','team','protection'])('经办身份 %s 深链无权读围栏，回访台隐藏入口',async(role)=>{
    const fetch=workspace(role,'/plots/plot-test-1?view=fence')
    expect(await screen.findByText('当前身份不能管理地块围栏。')).toBeTruthy()
    expect(fetch.mock.calls.some(([url])=>url.includes('/plots'))).toBe(false)
    cleanup()
    render(<FieldDesk role={role as VisitRole}/>)
    await screen.findByRole('heading',{name:'田间作业回访'})
    expect(screen.queryByRole('button',{name:'地块围栏'})).toBeNull()
  })
  it('联网地块不可读时，阻止进入并保持数据库模式',async()=>{
    workspace('farmer','/plots/plot-test-1?view=fence',true)
    expect(await screen.findByText('无权读取该地块')).toBeTruthy()
    expect(screen.queryByText(/^demo/)).toBeNull()
  })
  it('演示回访台自动定位到当前地块',async()=>{
    render(<FieldDesk role="farmer"/>)
    await screen.findByRole('heading',{name:'葡萄园04号地'})
    fireEvent.click(screen.getByRole('button',{name:'地块围栏'}))
    expect(await screen.findByText('demo / demo-plot-4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'返回作业回访'}))
    expect(await screen.findByRole('heading',{name:'葡萄园04号地'})).toBeTruthy()
  })
})
