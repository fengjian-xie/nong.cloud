import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Grape, MapPin, Sprout, Tractor } from 'lucide-react'
import { cardScenarios } from './community'
import { SectionTabs } from './SectionTabs'
import { farmerFeePolicy } from '../pricing'
import { FarmCard } from '../brand/FarmCard'
import { workTask } from './site'
import './card-section.css'

// 示例只在当前页面核对，不读卡、不请求业务接口。
const examples = [
  { icon: Sprout, title: '有机肥', partner: '农资服务站', doc: 'NZ-0106', fields: [['供货方', '农资服务站'], ['产品批号', 'F-0612'], ['采购规格', '40 kg / 袋']], amount: '12 袋' },
  { icon: Tractor, title: '葡萄园修剪', partner: '果树农服队', doc: 'NF-0107', fields: [['服务方', '果树农服队'], ['作业内容', '夏季修剪'], ['验收项目', '疏梢、摘心']], amount: '6.5 亩' },
  { icon: Grape, title: '巨峰葡萄', partner: '产地收购点', doc: 'SG-0108', fields: [['收货方', '产地收购点'], ['采收批次', 'PT-0809'], ['分级结果', '一级果']], amount: '320 kg' },
] as const
const names = cardScenarios.map(scenario => scenario.name)

export function CardSection({ preview = false }: { preview?: boolean }) {
  const [active, setActive] = useState(0)
  const [checked, setChecked] = useState<boolean[]>(() => examples.map(() => false))
  const [filter, setFilter] = useState('全部')
  const receipt = examples[active]
  const scenario = cardScenarios[active]
  const Icon = receipt.icon
  const done = checked[active]
  const pending = checked.filter(value => !value).length
  const matches = (index: number) => filter === '全部' || (checked[index] ? '已核对' : '待核对') === filter
  function inspect(index: number) {
    setActive(index)
    document.getElementById('card-scenario-tab-' + index)?.focus({ preventScroll: true })
    document.getElementById('card-receipt')?.scrollIntoView?.({ block: 'nearest' })
  }
  return (
    <section id="card" className="xq-wrap xq-section xq-card-section" aria-labelledby="card-title">
      <div className="pass-heading">
        <h1 id="card-title">农事记录卡</h1>
        <span><MapPin size={16}/>福建 · 福安</span>
      </div>
      <div className="pass-grid">
        <div className="pass-holder">
          <FarmCard/>
          <div className="pass-info">
            <h2>农事卡 · 数据交接凭证</h2>
            <p>门店先核对原小票，收购点先核对批号。确需读卡时，先征得持卡人同意。</p>
            <nav className="pass-work" aria-label="按场景进入工作台">
              {active===0 ? <>
                <a href={workTask('store-tap',preview)}>门店碰卡或扫码 <ArrowRight size={16}/></a>
                <a href={workTask('input-sales',preview)}>查看农资购货记录 <ArrowRight size={16}/></a>
              </> : active===1 ? <a href={workTask('didi',preview)}>进入农服工单 <ArrowRight size={16}/></a> : <>
                <a href={workTask('intakes',preview)}>登记收购或查交售 <ArrowRight size={16}/></a>
                <a href={workTask('trace-draft',preview)}>查看一品一码备料 <ArrowRight size={16}/></a>
              </>}
            </nav>
            <details><summary>办卡与补卡<ChevronDown size={18}/></summary><p>{farmerFeePolicy}</p></details>
          </div>
        </div>
        <article className="pass-receipt" id="card-receipt">
          <div className="pass-row"><h2>核对交接单</h2><span className="pass-demo">示例数据</span></div>
          <SectionTabs id="card-scenario" label="农事卡应用场景" items={names} active={active} onChange={setActive}/>
          <div id="card-scenario-panel" role="tabpanel" aria-labelledby={'card-scenario-tab-' + active} tabIndex={0}>
            <div className="pass-row pass-product">
              <div><Icon size={28} strokeWidth={1.65}/><h3>{receipt.title}</h3></div><strong>{receipt.amount}</strong>
            </div>
            <dl>
              {active!==0 && <div><dt>关联地块</dt><dd>赛岐葡萄园 · 01 号地</dd></div>}
              {receipt.fields.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
              <div><dt>交接单号</dt><dd>{receipt.doc}</dd></div>
            </dl>
            <div className="pass-perforation"/>
            <div className="pass-row pass-confirm">
              <span role="status" className={done ? 'pass-done' : 'pass-wait'}>{done ? '已核对' : '待核对'}</span>
              <button type="button" className={done ? 'pass-reset' : 'pass-action'} onClick={() => setChecked(previous => previous.map((value, i) => i === active ? !value : value))}>
                {done ? '重新核对' : '确认无误'}{!done && <Check size={18}/>}
              </button>
            </div>
            <p className="pass-disclaimer">仅供演示，刷新后重置。不会提交真实单据或发起付款。</p>
          </div>
        </article>
      </div>
      <div className="pass-log">
        <div className="pass-row">
          <h2>交接记录 <small>待核对 {pending} 笔</small></h2>
          <select value={filter} aria-label="筛选交接记录" onChange={event => setFilter(event.target.value)}>
            <option value="全部">全部状态</option><option>待核对</option><option>已核对</option>
          </select>
        </div>
        {examples.map((item, index) => matches(index) && <button type="button" key={item.doc} className="pass-entry" onClick={() => inspect(index)}>
          <span><item.icon size={22} strokeWidth={1.65}/>{item.title}</span><span>{item.partner}</span><span>{item.amount}</span>
          <span className={checked[index] ? 'pass-done' : 'pass-wait'}>{checked[index] ? '已核对' : '待核对'}</span><ArrowRight size={18}/>
        </button>)}
        {!examples.some((_, i) => matches(i)) && <p className="pass-empty">暂无{filter}的交接单</p>}
      </div>
      <div className="pass-explain">
        <h2>{scenario.name}流程</h2>
        <ol>{scenario.steps.map((step,i) => <li key={step}><span>0{i+1}</span>{step}</li>)}</ol>
        <p>{scenario.description}</p>
      </div>
    </section>
  )
}
