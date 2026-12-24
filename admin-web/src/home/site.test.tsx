// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RootApp } from '../app/RootApp'
import { businesses, homeTitle, isHomePreviewPath, isHomeSiteHost } from './site'

vi.mock('../app/AdminApp', () => ({ default: () => <div>管理员登录与后台</div> }))
afterEach(() => { cleanup(); vi.unstubAllEnvs() })
const setup = (hostname = 'nong.cloud', path = '/') => render(<MemoryRouter initialEntries={[path]}><RootApp hostname={hostname}/></MemoryRouter>)

describe('乡桥品牌官网', () => {
  it('域名与预览路径精确匹配', () => {
    expect(isHomeSiteHost('NONG.CLOUD.')).toBe(true)
    expect(isHomeSiteHost('www.nong.cloud')).toBe(true)
    for (const host of ['m.nong.cloud', 'api.nong.cloud', 'nong.cloud:443', 'nong.cloud.attacker.test']) expect(isHomeSiteHost(host)).toBe(false)
    expect(isHomePreviewPath('/home-preview')).toBe(true)
    expect(isHomePreviewPath('/home-preview/deeper')).toBe(true)
    expect(isHomePreviewPath('/home-previews')).toBe(false)
  })
  it('县域入口使用当前视觉识别且无需登录', async () => {
    setup()
    expect(await screen.findByRole('heading',{level:1,name:'县域农事与产地交付服务商'})).toBeTruthy()
    await waitFor(() => expect(document.title).toBe(homeTitle))
    expect(screen.getByAltText('乡桥农业').getAttribute('src')).toContain('xiangqiao-vi-lockup')
    expect(screen.getByRole('link',{name:/进入工作台/}).getAttribute('href')).toBe('https://work.nong.cloud/')
    expect(screen.queryByText('管理员登录与后台')).toBeNull()
    expect(screen.getByText(/未接入实时县/)).toBeTruthy()
  })
  it('农事服务七项与农产品供应链一项均可切换', async () => {
    setup()
    const tabs=within(await screen.findByRole('tablist',{name:'县域业务目录'})).getAllByRole('tab')
    expect(tabs.map(tab=>tab.textContent)).toEqual(['农事记录','农事记录卡','农服嘀嘀','云农场','农产品状态一览图','农业生产要素一览图','农事作业标准','县域农产品供销信息共享'])
    for(const tab of tabs){
      fireEvent.click(tab)
      expect(tab.getAttribute('aria-selected')).toBe('true')
      expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(tab.id)
    }
    fireEvent.keyDown(tabs[3],{key:'Home'})
    expect(document.activeElement).toBe(tabs[0])
    fireEvent.keyDown(tabs[0],{key:'ArrowDown'})
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
  })
  it('农事记录资源说明数据来源，线索不能充当用药证据',async()=>{
    setup('127.0.0.1','/home-preview#business')
    await screen.findByRole('heading',{name:'农事记录'})
    for(const b of businesses)expect(screen.getByRole('heading',{name:b.title})).toBeTruthy()
    expect(screen.getByText(/农资采购记录不能证明实际用药/)).toBeTruthy()
    expect(screen.getByText(/该体系不替代绿色食品等法定认证/)).toBeTruthy()
    expect(screen.getByRole('link',{name:/进入作业台账/}).getAttribute('href')).toBe('/field?role=farmer')
    expect(screen.getByRole('link',{name:/查看采集演示/}).getAttribute('href')).toBe('/capture')
    expect(screen.getByRole('link',{name:/全部服务入口/}).getAttribute('href')).toBe('/platform')
  })
  it('预览锚点和本地工作台不跳回后台',async()=>{
    setup('localhost','/home-preview')
    expect((await screen.findByRole('link',{name:'乡桥农事中心首页'})).getAttribute('href')).toBe('/home-preview')
    for(const a of screen.getAllByRole('link',{name:'农事记录'}))expect(a.getAttribute('href')).toBe('#business')
    expect(screen.getByRole('link',{name:/进入工作台/}).getAttribute('href')).toBe('/work-preview/')
    expect(screen.getByRole('link',{name:'乡桥云农场'}).getAttribute('href')).toBe('/cloud-preview')
  })
  it('县域底图可切换县域、作物模型和业务视图', async () => {
    setup('localhost', '/home-preview')
    await screen.findByLabelText('当前县域')
    fireEvent.change(screen.getByLabelText('作物模型'), { target: { value: 'orange' } })
    expect(screen.getByRole('img', { name: '福安市岳秀脐橙生长阶段示意图' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /生产要素/ }))
    expect(screen.getByRole('caption', { name: '福安市生产要素登记示例' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('省 / 自治区 / 直辖市'), { target: { value: '110000' } })
    expect(screen.queryByRole('table', { name: '福安市生产要素登记示例' })).toBeNull()
    expect(screen.getByText(/东城区 · 农业生产要素一览图待接入/)).toBeTruthy()
  })
  it('API入口优先，home-site模式与后台隔离', async () => {
    vi.stubEnv('MODE', 'home-site')
    const view = setup('127.0.0.1', '/login')
    expect(await screen.findByRole('heading', { level: 1, name: /县域农事与产地交付服务商/ })).toBeTruthy()
    view.unmount()
    setup('api.nong.cloud')
    expect(await screen.findByRole('heading', { name: 'API开放平台' })).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 1, name: /县域农事与产地交付服务商/ })).toBeNull()
  })
})

describe('从县域官网进入工作台', () => {
  it('首屏的收购、发运、追溯与成本调查入口不影响地块图和作物切换', async () => {
    setup()
    const short = within(await screen.findByRole('navigation', {name:'县域服务快捷入口'}))
    expect(short.getByRole('link',{name:'农事服务'}).getAttribute('href')).toBe('#agriculture')
    for (const [name,view] of [['产地收购','intakes'],['发运签收','delivery'],['追溯备料','trace-draft']]) {
      expect(short.getByRole('link',{name}).getAttribute('href')).toBe('https://work.nong.cloud/?view='+view)
    }
    expect(screen.getByRole('link',{name:'农产品成本调查'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=cost-survey')
    expect(screen.getByRole('link',{name:'地方特色成本调查专题'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=local-cost')
    expect(screen.getByRole('img',{name:'福安市巨峰葡萄生长阶段示意图'})).toBeTruthy()
    fireEvent.click(screen.getByRole('tab',{name:'农事记录'}))
    expect(screen.getByRole('link',{name:'农产品成本调查'})).toBeTruthy()
    fireEvent.click(screen.getByRole('tab',{name:'农事记录卡'}))
    expect(screen.getByRole('link',{name:'门店碰卡或扫码'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=store-tap')
    expect(screen.getByRole('link',{name:'农资购货记录'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=input-sales')
  })
  it('供应链锚点指向工作区顶部，核对收购、交售、发运及备料边界',async()=>{
    setup('nong.cloud','/#supply')
    const nav=within(await screen.findByRole('navigation',{name:'主要导航'}))
    const link=nav.getByRole('link',{name:'产地交付'})
    expect(link.getAttribute('aria-current')).toBe('page')
    expect(document.getElementById('supply')?.classList.contains('xq-county-workspace')).toBe(true)
    expect(screen.getByRole('tab',{name:'县域农产品供销信息共享'}).getAttribute('aria-selected')).toBe('true')
    const flow=within(screen.getByRole('region',{name:'产地收购与交付'}))
    expect(flow.getAllByRole('listitem')).toHaveLength(4)
    expect(flow.getByText(/未向省级平台报送/)).toBeTruthy()
    expect(flow.getByText(/不扣库存、不发起付款/)).toBeTruthy()
    for(const [name,view] of [['收购登记与交售历史','intakes'],['一品一码备料草稿','trace-draft'],['发运与收货验收','delivery']]){
      expect(flow.getByRole('link',{name}).getAttribute('href')).toBe('https://work.nong.cloud/?view='+view)
    }
    fireEvent.change(screen.getByLabelText('省 / 自治区 / 直辖市'),{target:{value:'110000'}})
    expect(screen.getByText(/东城区 · 县域农产品供销信息共享待接入/)).toBeTruthy()
    expect(screen.queryByText('今天可采 · 巨峰葡萄')).toBeNull()
  })
  it('农资场景不预设使用地块，切换到收购保留授权提示和专属入口',async()=>{
    setup('nong.cloud','/#card')
    const panel=within(await screen.findByRole('region',{name:'农事记录卡'}))
    expect(panel.queryByText('关联地块')).toBeNull()
    expect(panel.getByText(/已自动关联的小票无需再碰卡/)).toBeTruthy()
    expect(panel.getByRole('link',{name:'门店碰卡或扫码'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=store-tap')
    fireEvent.click(panel.getByRole('tab',{name:'收购销售'}))
    expect(panel.getByText(/收购商看不到其他农事记录/)).toBeTruthy()
    expect(panel.getByRole('link',{name:'登记收购或查交售'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=intakes')
    expect(panel.getByRole('link',{name:'查看一品一码备料'}).getAttribute('href')).toBe('https://work.nong.cloud/?view=trace-draft')
  })
  it('子目录资源前缀与页面路由可独立部署，工作台保持独立域名',async()=>{
    const {homeMount,workTask}=await import('./site')
    expect(homeMount('/release/home/','/release/home/')).toBe('/release/home')
    expect(homeMount('/','/release/home/')).toBe('/')
    expect(homeMount('/release/home-other/','/release/home/')).toBe('/')
    expect(homeMount('/','./')).toBe('/')
    vi.stubEnv('VITE_DATA_MODE','backend')
    expect(workTask('intakes',true)).toBe('/?view=intakes')
    expect(workTask('intakes')).toBe('https://work.nong.cloud/?view=intakes')
  })
})
