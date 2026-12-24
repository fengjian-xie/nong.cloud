import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ArrowRight, Camera, Database, MapPin, RadioTower, Tractor, Zap, NotebookPen, CreditCard, Sprout, Grape, Combine, ListChecks, Store } from 'lucide-react'
import './county-platform.css'
import areaData from 'china-area-data/data.json'
import { cropStages, cropSources } from './cropStages'
import { isHomePreviewPath, workTask } from './site'
const localPreview=()=>location.protocol==='file:'?'http://127.0.0.1:4328':''
import { useLocation } from 'react-router-dom'
import { TencentMap } from './TencentMap'

const areas = areaData as Record<string, Record<string, string>>
const children = (code: string) => Object.entries(areas[code] ?? {})

const views = [
  { id: 'records', name: '农事记录', icon: NotebookPen, task: '查看作业台账', detail: '#business', more:'了解自动记录与代办', steps:[['地块与设备','画出地块边界，为喷雾器绑定标签和定位网关。'],['自动记录','设备回传作业轨迹，按地块归集，已授权的线索自动交给代办人。'],['核对用药','只有设备无法判断的细节需要补记。药名和配比无法核实，可标记未知。']] },
  { id: 'cards', name: '农事记录卡', icon: CreditCard, task: '查看我的记录卡', detail: '#card', more:'翻看实体卡样张', steps:[['申请开卡','在工作台提交申请，由中心核对身份后登记。'],['关联作业','将记录卡关联到设备，按授权范围查看相关地块与作业。'],['挂失与补办','卡片遗失后可申请挂失，保留原有农事记录。']] },
  { id: 'services', name: '农服嘀嘀', icon: Tractor, task: '进入农服工单' },
  { id: 'farm', name: '云农场', icon: Sprout, task: '进入我的农场', detail:'farm',more:'浏览消费者端示例', steps:[['我的地块','按地块查看种植作物、面积和核验状态。'],['农事动态','回看自己的作业记录与田间进度。'],['公开展示','面向消费者的示例与私人台账分开。对外分享需要另行授权。']] },
  { id: 'growth', name: '农产品状态一览图', icon: Grape, task: '查看我的农产品' },
  { id: 'factors', name: '农业生产要素一览图', icon: Combine, task: '查看我的生产要素' },
  { id: 'standards', name: '农事作业标准', icon: ListChecks, task: '核对作业要求', detail:'#standards', more:'查看角色与环节标准', steps:[['作业前','确认地块、作业对象、授权人和服务范围。'],['作业中','记录日期、地点、作业类型和现场证据，明确各项数据来源。'],['作业后','复核缺失项和异常，保留修改记录。这里提供平台作业核对清单。']] },
  { id: 'market', name: '县域农产品供销信息共享', icon: Store, task: '发布或查询供销信息' },
] as const
type ViewId = typeof views[number]['id']
const workView = {records:'records', cards:'cards', services:'didi', farm:'farm', growth:'products', factors:'factors', standards:'standards', market:'supply'}
const crops = {
  grape: { name: '巨峰葡萄', start: '#efe6f5', end: '#5b276f', stage: '转色期', color: '#7d4390' },
  peach: { name: '穆阳水蜜桃', start: '#fde9ec', end: '#dc6f82', stage: '膨果期', color: '#e59aaa' },
  orange: { name: '岳秀脐橙', start: '#fff4c7', end: '#e98321', stage: '着色期', color: '#f0a64c' },
} as const

type CropId = keyof typeof crops

const plots = [
  { id: 'G-0321', x: '58%', y: '54%', stage: 7, area: '12.6亩', altitude: '128米', owner: '福安市某果业合作社', source: '北斗芯片 + 人工确认' },
  { id: 'G-0186', x: '39%', y: '34%', stage: 3, area: '8.2亩', altitude: '96米', owner: '林某家庭农场', source: '农具芯片轨迹' },
  { id: 'G-0418', x: '71%', y: '31%', stage: 9, area: '16.4亩', altitude: '154米', owner: '溪柄镇示例主体', source: '穿戴相机记录' },
  { id: 'G-0277', x: '29%', y: '63%', stage: 5, area: '6.8亩', altitude: '82米', owner: '赛岐镇示例主体', source: '小程序作业记录' },
  { id: 'G-0503', x: '78%', y: '67%', stage: 2, area: '10.1亩', altitude: '174米', owner: '穆阳镇示例主体', source: '待核验记录' },
] as const

type Plot = (typeof plots)[number]

const factorRows = [
  ['农机设备', '86台', '拖拉机、植保机等；登记属性可扩展'],
  ['无人机', '3个型号 / 8名飞手', '累计飞行356小时（登记示例）'],
  ['冷库', '1,200㎡ / 2,400m³', '设备6台；容量与温控分开记录'],
  ['加工车间', '4处', '近7日存在用电信号，不等于持续生产'],
] as const

const stages = Array.from({ length: 10 }, (_, index) => index + 1)

function stageColor(crop: CropId, stage: number) {
  const palette: Record<CropId, string[]> = {
    grape: ['#f2ecf7', '#e4d6ee', '#d4bde1', '#c09ecf', '#a77fba', '#9160a5', '#7d438f', '#6d347f', '#5e286f', '#4e1f5f'],
    peach: ['#fff0f2', '#fce1e5', '#f8cdd4', '#f3b9c4', '#eca3b2', '#e88fa2', '#e17d94', '#da6e87', '#cf5f7a', '#c34f6d'],
    orange: ['#fff6cc', '#ffedaa', '#ffe185', '#ffd164', '#f9bd49', '#f2a938', '#ed962b', '#e98422', '#dc7118', '#c95d0d'],
  }
  return palette[crop][stage - 1]
}

export function CountyPlatformSection({section=''}:{section?:string}) {
  const locationState=useLocation()
  const sectionKey=locationState.key+section
  const [selectedView, setSelectedView] = useState<{id:ViewId,section:string}>()
  const activeView = selectedView?.section===sectionKey ? selectedView.id : section==='#supply'?'market':section==='#agriculture'?'records':'growth'
  const setActiveView = (id:ViewId)=>setSelectedView({id,section:sectionKey})
  const preview=isHomePreviewPath(locationState.pathname)
  const local=preview||Boolean(localPreview())
  const href=(id:ViewId) => (local ? localPreview()+'/platform' : 'https://work.nong.cloud/')+'?view='+workView[id]
  const selected = views.find(item=>item.id===activeView)!
  const openTab = (id:ViewId) => {
    setActiveView(id)
    if (window.innerWidth < 850) requestAnimationFrame(()=>document.getElementById('county-view')?.scrollIntoView?.({block:'start'}))
  }
  const [province, setProvince] = useState('350000')
  const [city, setCity] = useState('350900')
  const [county, setCounty] = useState('350981')
  const [crop, setCrop] = useState<CropId>('grape')
  const [selectedPlot, setSelectedPlot] = useState<Plot>(plots[0])
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [mapOpened, setMapOpened] = useState(false)
  const profile = { name: areas[city]?.[county] ?? areas[province]?.[city] ?? areas['86'][province], region: `${areas['86'][province]} · ${areas[province]?.[city] ?? ''}`, townships: `行政区划代码 ${county || city || province}`, plots: '示例地块 5 块' }
  const isDemoCounty = county === '350981'
  function changeProvince(value: string) {
    const nextCity = children(value)[0]?.[0] ?? ''
    setProvince(value); setCity(nextCity); setCounty(children(nextCity)[0]?.[0] ?? '')
  }
  function changeCity(value: string) { setCity(value); setCounty(children(value)[0]?.[0] ?? '') }
  const cropProfile = crops[crop]
  const stageLabel = useMemo(() => `${cropProfile.name} · 10阶段模型`, [cropProfile.name])

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    let next = index
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % views.length
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index + views.length - 1) % views.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = views.length - 1
    setActiveView(views[next].id)
    tabRefs.current[next]?.focus()
  }

  return <section id="county-platform" className="xq-county-platform" aria-labelledby="county-platform-title">
    <div className="xq-wrap">
      <div className="xq-county-heading">
        <div>
          <div className="field-kicker">乡桥农业 / {profile.name}</div><h1 id="county-platform-title">县域农事与产地交付服务商</h1>
          <nav className="xq-lanes" aria-label="县域服务快捷入口">
            <a href="#agriculture" onClick={()=>setSelectedView(undefined)}>农事服务</a>
            <a href={workTask('intakes',preview)}>产地收购</a>
            <a href={workTask('delivery',preview)}>发运签收</a>
            <a href={workTask('trace-draft',preview)}>追溯备料</a>
          </nav>
        </div>
        <div className="xq-county-selector">
          <label htmlFor="province-select">省 / 自治区 / 直辖市</label>
          <select id="province-select" value={province} onChange={event => changeProvince(event.target.value)}>{children('86').map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
          <label htmlFor="city-select">城市 / 地区</label>
          <select id="city-select" value={city} onChange={event => changeCity(event.target.value)} disabled={!children(province).length}>{children(province).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
          <label htmlFor="county-select">当前县域</label>
          <select id="county-select" value={county} onChange={event => setCounty(event.target.value)} disabled={!children(city).length}>
            {children(city).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>

        </div>
      </div>

      <div className="xq-county-workspace" id={section==='#supply'?'supply':'agriculture'}>
        <div className="county-directory" role="tablist" aria-label="县域业务目录" aria-orientation="vertical">
          {views.map((view, index) => <div key={view.id} role="presentation">
            {(index===0 || index===7) && <h2 className={index===7?'county-origin-title':undefined}>{index===0?'农事服务':'供销与产地交付'}</h2>}
            <button id={'county-tab-'+view.id} aria-controls="county-view" ref={element=>{tabRefs.current[index]=element}} type="button" role="tab" tabIndex={activeView===view.id ? 0 : -1} aria-selected={activeView===view.id} onClick={()=>openTab(view.id)} onKeyDown={event=>handleTabKey(event,index)}>
              <view.icon size={18} aria-hidden="true"/>{view.name}
            </button>
          </div>)}
        </div>
        <div id="county-view" className="xq-county-panel" role="tabpanel" aria-labelledby={'county-tab-'+activeView} tabIndex={0}>
          <div className="xq-county-panel-head"><div><span>{profile.name} · {profile.townships}</span><h3>{selected.name}</h3></div>
            {isDemoCounty && !('steps' in selected) && <p>福安示例 · 未接入实时县域数据</p>}
          </div>
          {isDemoCounty && <div className="county-actions">
            <a href={href(activeView)}>{selected.task} <ArrowRight size={16}/></a>
            {'detail' in selected && <a href={selected.detail==='farm'?(local?localPreview()+'/cloud-preview':'https://nc.nong.cloud/'):selected.detail}>{selected.more} →</a>}
            {(['growth','factors','records'].includes(activeView)) && <a href={local ? localPreview()+'/fence' : 'https://work.nong.cloud/plots?view=fence'}><MapPin size={16}/> 地块地图与电子围栏 <ArrowRight size={14}/></a>}
            {(activeView==='records'||activeView==='growth') && <a href={workTask('cost-survey',preview)}>农产品成本调查 <ArrowRight size={16}/></a>}
            {(activeView==='records'||activeView==='growth') && <a href={workTask('local-cost',preview)}>地方特色成本调查专题 <ArrowRight size={16}/></a>}
            {activeView!=='market'&&<><a href={workTask('training',preview)}>农事培训 <ArrowRight size={16}/></a>
             <a href={workTask('repair',preview)}>设备维修 <ArrowRight size={16}/></a></>}
            <a href={workTask('rankings',preview)}>分类排行榜 <ArrowRight size={16}/></a>
            {activeView==='cards' && <a href={workTask('store-tap',preview)}>门店碰卡或扫码 <ArrowRight size={16}/></a>}
            {activeView==='cards' && <a href={workTask('input-sales',preview)}>农资购货记录 <ArrowRight size={16}/></a>}
          </div>}
          {activeView==='market' && <section className="origin-journey" aria-label="产地收购与交付">
            <ol>
              <li><span>01</span><h4>登记收购</h4><p>收购商按原单填写批号、品种、等级、过磅净重和单价。</p></li>
              <li><span>02</span><h4>核对地块</h4><p>经交售人同意，碰卡或扫卡背码，确认这批货的来源地块。</p></li>
              <li><span>03</span><h4>同步交售</h4><p>农户、合作社可查本批交售记录，双方可核对追溯资料。</p></li>
              <li><span>04</span><h4>发运验收</h4><p>发货方另选库存批次，登记件数、运单。收货方按实签收或反馈异常。</p></li>
            </ol>
            <nav aria-label="按交付环节办理">
              <a href={workTask('intakes',preview)}>收购登记与交售历史 <ArrowRight size={16}/></a>
              <a href={workTask('trace-draft',preview)}>一品一码备料草稿 <ArrowRight size={16}/></a>
              <a href={workTask('finance',preview)}>供应链金融 <ArrowRight size={16}/></a>
              <a href={workTask('delivery',preview)}>发运与收货验收 <ArrowRight size={16}/></a>
            </nav>
            <p>按登录身份和所属县域办理。收购登记不扣库存、不发起付款。备料草稿仅供核对，未向省级平台报送。</p>
          </section>}
          {isDemoCounty && 'steps' in selected && <ol className="county-steps">{selected.steps.map(([title,text],i)=><li key={title}><span>0{i+1}</span><div><strong>{title}</strong><p>{text}</p></div></li>)}</ol>}
          {(activeView === 'growth' || activeView === 'factors') && import.meta.env.VITE_TENCENT_MAP_KEY && !preview && <details className="field-tools" onToggle={event => { if (event.currentTarget.open) setMapOpened(true) }}><summary>打开腾讯地图 · 划地块</summary>{mapOpened && <TencentMap key={county} county={county} name={profile.name}/>}</details>}

          {!isDemoCounty ? <div className="xq-data-view" role="status"><h4>{profile.name} · {selected.name}待接入</h4><p>已切换到当前区域。当地地块、设备、供需与服务队数据接入后，将在这里展示。</p><a href="#join">查看县域接入与成员申请 →</a><p>可选择福建省 / 宁德市 / 福安市查看业务示例。目录缺项或区划调整可在县域接入时校正。</p></div> : <>
          {activeView === 'growth' ? <div className="xq-growth-view">
            <div className="xq-map-toolbar"><label htmlFor="crop-select">作物模型</label><select id="crop-select" value={crop} onChange={event => setCrop(event.target.value as CropId)}><option value="grape">巨峰葡萄</option><option value="peach">穆阳水蜜桃</option><option value="orange">岳秀脐橙</option></select><span>{profile.plots}</span></div>
            <div className="xq-map-and-evidence">
              <figure className="xq-county-map" aria-describedby="county-map-caption">
                <svg viewBox="0 0 720 420" role="img" aria-label={`${profile.name}${cropProfile.name}生长阶段示意图`}><path d="M79 202 127 112 230 80 293 35 402 70 484 40 604 98 654 188 611 276 655 337 534 386 436 353 345 399 261 355 156 372 95 308 48 273Z" fill="#edf2e9" stroke="#1c6b43" strokeWidth="3"/><path d="M130 127 219 96 275 148 213 207 117 191Z" fill="#dce8d5"/><path d="M285 60 392 85 374 172 278 151Z" fill="#c9dfbd"/><path d="M404 84 535 68 602 124 536 190 381 171Z" fill="#dbe9d3"/><path d="M75 214 211 210 241 291 141 347 84 286Z" fill="#c5dfb9"/><path d="M218 211 376 174 455 252 366 360 243 294Z" fill="#e1ebdc"/><path d="M459 194 600 144 632 213 585 294 465 252Z" fill="#cde1c4"/><path d="M459 259 583 300 617 338 520 375 425 347Z" fill="#dce9d5"/></svg>
                <strong className="xq-map-name">{profile.name}</strong>
                {plots.map(plot => <button key={plot.id} type="button" className={`xq-plot-point ${selectedPlot.id === plot.id ? 'is-selected' : ''}`} style={{ left: plot.x, top: plot.y, '--plot-color': stageColor(crop, plot.stage) } as CSSProperties} aria-label={`地块${plot.id}，${cropProfile.name}第${plot.stage}阶段`} onMouseEnter={() => setSelectedPlot(plot)} onFocus={() => setSelectedPlot(plot)} onClick={() => setSelectedPlot(plot)}><span>{plot.stage}</span></button>)}
                <figcaption id="county-map-caption">颜色表达作物阶段模型，不代表法定测绘边界或实时成熟度。</figcaption>
              </figure>
              <aside className="xq-plot-detail" aria-label="所选地块详情"><span>地块 {selectedPlot.id}</span><h4>{cropProfile.name} · 第{selectedPlot.stage}阶段</h4><dl><div><dt>参考状态</dt><dd>{selectedPlot.stage >= 8 ? cropProfile.stage : '生长期'}</dd></div><div><dt>面积</dt><dd>{selectedPlot.area}</dd></div><div><dt>海拔</dt><dd>{selectedPlot.altitude}</dd></div><div><dt>经营主体</dt><dd>{selectedPlot.owner}</dd></div><div><dt>记录来源</dt><dd>{selectedPlot.source}</dd></div></dl><a href="#business">了解农事记录<ArrowRight size={15}/></a></aside>
            </div>
            <div className="xq-stage-legend" aria-label={stageLabel}>{stages.map(stage => <span key={stage}><i style={{ background: stageColor(crop, stage) }}/>{stage} · {cropStages[crop][stage - 1]}</span>)}</div>
            <div className="xq-data-view"><h4>当前示例阶段：{cropStages[crop][selectedPlot.stage - 1]}</h4><p>十阶段为平台展示分段，参考通用作物资料整理；巨峰、穆阳水蜜桃和岳秀脐橙的县域品种模型仍需农技人员校准。阶段由现场物候、作业记录和人工复核共同确认，不按日期或轨迹直接判定。</p><a href={cropSources[crop].url} target="_blank" rel="noopener noreferrer">{cropSources[crop].title} ↗</a><h4>“三品一标”产品档案</h4><p>绿色食品 · 有机农产品 · 名特优新农产品 · 地理标志农产品</p><p>关联产品名称、持证或登记主体、证书 / 登记编号、产地范围、有效期与核验来源。当前示例未绑定有效资质，不代表上述品种均已获认证或登记。</p><a href="https://app.www.gov.cn/govdata/gov/202510/29/539166/article.html" target="_blank" rel="noopener noreferrer">查看农产品“三品一标”官方说明 ↗</a></div>
            <div className="xq-evidence-rail"><article><RadioTower aria-hidden="true"/><div><h4>北斗低成本农具芯片</h4><p>记录农具到达、移动轨迹、离开时间和绑定农具；不能单独证明施肥或施药内容。</p></div></article><article><Camera aria-hidden="true"/><div><h4>穿戴式相机记录</h4><p>补充定位、作业时间与配比影像；需获得作业人员及可能入镜人员授权。</p></div></article></div>
          </div> : null}

          {activeView === 'factors' ? <div className="xq-data-view"><div className="xq-view-intro"><Tractor/><div><h4>登记能力 + 运行信号</h4><p>设备属性允许按县域产业自定义，电力接口只做经营状态的佐证，不直接判定产能。</p></div></div><div className="xq-semantic-table" role="region" aria-label="生产要素示例数据" tabIndex={0}><table><caption>{profile.name}生产要素登记示例</caption><thead><tr><th scope="col">要素</th><th scope="col">登记规模</th><th scope="col">可核验信息</th></tr></thead><tbody>{factorRows.map(row => <tr key={row[0]}><th scope="row">{row[0]}</th><td>{row[1]}</td><td>{row[2]}</td></tr>)}</tbody></table></div><p className="xq-data-warning"><Zap size={16}/> 用电信号可用于发现“可能运行/可能停产”的线索，必须结合主体确认、设备记录或现场核验。</p></div> : null}

          {activeView === 'market' ? <div className="xq-data-view"><div className="xq-market-columns"><article><span>供应方发布</span><h4>今天可采 · 巨峰葡萄</h4><dl><div><dt>等级</dt><dd>优选果</dd></div><div><dt>数量</dt><dd>约1,600斤</dd></div><div><dt>采收方式</dt><dd>园区自提 / 可协商配送</dd></div><div><dt>可信边界</dt><dd>待采购方现场验货</dd></div></dl><a href={href('market')}>查看县域供应</a></article><article><span>采购方发布</span><h4>今日求购 · 一级葡萄</h4><dl><div><dt>需求量</dt><dd>2,500斤</dd></div><div><dt>交付窗口</dt><dd>今日14:00前</dd></div><div><dt>集中地址</dt><dd>赛岐镇示例集货点</dd></div><div><dt>收货方式</dt><dd>上门采收</dd></div></dl><a href={href('market')}>查看县域求购</a></article></div><p className="xq-data-warning"><Database size={16}/> 数量、等级和时间均由发布方声明；平台保留版本和交接证据，不替代验货、合同与结算。</p></div> : null}

          {activeView === 'services' ? <div className="xq-data-view"><div className="xq-dispatch-flow"><article><span>服务供给</span><h4>县域农服队伍</h4><ul><li>植保飞防 · 3支队伍</li><li>修剪绑蔓 · 5支队伍</li><li>农机作业 · 8名机手</li></ul></article><div className="xq-dispatch-core"><MapPin/><strong>按地块、时间、能力匹配</strong><small>平台推荐，不自动派单</small></div><article><span>作业需求</span><h4>经营主体待服务</h4><ul><li>赛岐镇 · 飞防120亩</li><li>穆阳镇 · 修剪80亩</li><li>溪柄镇 · 深翻45亩</li></ul></article></div><div className="xq-service-steps"><span>发布需求</span><ArrowRight/><span>资质与档期匹配</span><ArrowRight/><span>双方确认</span><ArrowRight/><span>作业留痕</span><ArrowRight/><span>独立验收</span></div></div> : null}
          </>}
        </div>
      </div>

    </div>
  </section>
}
