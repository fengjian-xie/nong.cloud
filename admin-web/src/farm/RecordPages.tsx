import { ArrowUpRight, MapPin, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useFarm } from './FarmProvider'
import type { Card, FarmRecord } from './model'
import { AuditTrail, FarmPage, Modal, Panel, PlotSelect, SearchField, Stats, Table, Tag, useSearchRows } from './ui'
import { farmerFeePolicy } from '../pricing'
import { FieldDesk } from '../field/FieldDesk'
import { FarmCard } from '../brand/FarmCard'
import { centerPath } from '../app/centers'

const cardStatuses = ['全部', '已激活', '未激活', '已挂失'] as const
const recordsPath = (id: string) => `${centerPath('production', 'records')}?card=${encodeURIComponent(id)}`

function CardStatus({ status }: { status: Card['status'] }) {
  return <Tag tone={status === '已激活' ? 'green' : status === '已挂失' ? 'red' : 'gray'}>{status}</Tag>
}

export function CardsPage() {
  const { state } = useFarm()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<typeof cardStatuses[number]>('全部')
  const [selectedId, setSelectedId] = useState<string>()
  const selected = state.cards.find(card => card.id === selectedId)
  const search = query.trim().toLowerCase()
  const matches = state.cards.filter(card =>
    [card.id, card.farmer, card.delegate].some(value => value.toLowerCase().includes(search))
  )
  const rows = matches.filter(card => status === '全部' || card.status === status)
  return <FarmPage title="农事卡管理" description="核对持卡人和代办人，办理激活、挂失与恢复。">
    <div className="card-ledger">
      <Panel title="卡片台账" action={<SearchField value={query} onChange={setQuery} placeholder="搜索卡号、农户或代办人"/>}>
        <div className="ledger-filters" role="group" aria-label="按卡片状态筛选">
          {cardStatuses.map(value => (
            <button key={value} type="button" aria-pressed={value === status} onClick={() => setStatus(value)}>
              {value}<strong>{value === '全部' ? matches.length : matches.filter(card => card.status === value).length}</strong>
            </button>
          ))}
        </div>
        <Table headers={['卡号', '持卡农户', '代办人 / 合作社', '卡片状态', '农事记录', '操作']} empty={!rows.length}>
          {rows.map(card => {
            const records = state.records.filter(record => record.cardId === card.id)
            const pending = records.filter(record => !record.synced).length
            return <tr key={card.id}>
              <td><strong>{card.id}</strong></td>
              <td>{card.farmer}</td>
              <td>{card.delegate}</td>
              <td><CardStatus status={card.status}/></td>
              <td>{records.length ? <Link className="farm-link" to={recordsPath(card.id)} aria-label={`查看 ${card.id} 的 ${records.length} 条农事记录`}>
                {records.length} 条{pending ? ` · ${pending} 条待同步` : ''}<ArrowUpRight size={14}/>
              </Link> : '—'}</td>
              <td><button type="button" className="ledger-action" onClick={() => setSelectedId(card.id)}>
                {card.status === '未激活' ? '激活绑定' : card.status === '已挂失' ? '查看与恢复' : '管理'}
              </button></td>
            </tr>
          })}
        </Table>
      </Panel>
      <aside className="ledger-guide" aria-label="农事卡使用说明">
        <FarmCard/>
        <h2>一张卡，核对三类交接</h2>
        <dl>
          <div><dt>买农资</dt><dd>核对品名、批次和数量</dd></div>
          <div><dt>找农服</dt><dd>核对地块、作业和验收单</dd></div>
          <div><dt>卖产品</dt><dd>核对等级、重量和收购单</dd></div>
        </dl>
        <p>农户在小程序选择作业、记录开工和收工。出示卡片后，双方仍需确认交接清单。</p>
        <p>{farmerFeePolicy}</p>
      </aside>
    </div>
    <AuditTrail/>
    {selected && <CardEditor card={selected} onClose={() => setSelectedId(undefined)}/>}
  </FarmPage>
}

function CardEditor({ card, onClose }: { card: Card; onClose: () => void }) {
  const { state, commit } = useFarm()
  const [farmer, setFarmer] = useState('')
  const [delegate, setDelegate] = useState('')
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const records = state.records.filter(record => record.cardId === card.id)
  const lost = card.status === '已挂失'
  return <Modal title={`${card.id} · ${card.status === '未激活' ? '激活绑定' : '持卡信息'}`} onClose={onClose}>
    <div className="farm-form ledger-details">
      <div className="ledger-status"><CardStatus status={card.status}/><span>仅保存在本机演示</span></div>
      {card.status === '未激活' ? <form onSubmit={event => {
        event.preventDefault()
        if (!farmer.trim() || !delegate.trim() || !consent) return setError('请填写农户、代办人并勾选授权确认')
        if (commit({ type: 'activate', id: card.id, farmer, delegate, consent })) onClose()
        else setError('未能保存，请核对授权和卡片状态。')
      }}>
        <label>农户姓名<input value={farmer} onChange={event => setFarmer(event.target.value)} required maxLength={30}/></label>
        <label>代办人 / 合作社<input value={delegate} onChange={event => setDelegate(event.target.value)} required maxLength={50}/></label>
        <label className="farm-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/>已取得农户的绑卡及代办授权（示例）</label>
        <p className="farm-note">本次授权仅用于绑卡。共享地块、位置或其他记录需另行授权。</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary-inline">保存演示绑定</button>
      </form> : <>
        <dl>
          <div><dt>持卡农户</dt><dd>{card.farmer}</dd></div>
          <div><dt>代办人 / 合作社</dt><dd>{card.delegate}</dd></div>
          <div><dt>农事记录</dt><dd>{records.length ? <Link to={recordsPath(card.id)} className="farm-link">查看 {records.length} 条记录 <ArrowUpRight size={14}/></Link> : '暂无记录'}</dd></div>
        </dl>
        <p className="farm-note">{lost ? '请在核对持卡人身份、确认原卡已找回后恢复。' : '挂失后暂停使用本卡，保留此前的农事记录。'}</p>
        {error && <p role="alert">{error}</p>}
        <div className="farm-modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>取消</button>
          <button type="button" className={lost ? 'primary-inline' : 'ledger-loss'} onClick={() => {
            if (commit({ type: 'cardStatus', id: card.id, status: lost ? '已激活' : '已挂失' })) onClose()
            else setError('操作未完成，请重新核对卡片状态。')
          }}>{lost ? '恢复卡片（演示）' : '挂失停用（演示）'}</button>
        </div>
      </>}
    </div>
  </Modal>
}

export function RecordsPage() {
  const { state } = useFarm()
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || '全部'
  const cardId = params.get('card')
  const records = state.records.filter(record => !cardId || cardId === record.cardId)
  const { query, setQuery, visible } = useSearchRows(records)
  const [selected, setSelected] = useState<FarmRecord | null>(null)
  const [onlyAbnormal, setOnlyAbnormal] = useState(false)
  const rows = visible.filter(r => (status === '全部' || r.status === status) && (!params.get('plot') || (r.review?.plotId || r.plotId) === params.get('plot')) && (!onlyAbnormal || r.accuracy === null || r.accuracy > 30))
  if (params.get('view')==='visits') return <div className="farm-page">
    <Link className="farm-link" to={centerPath('production','records')}>← 返回农事记录</Link>
    <FieldDesk role="admin"/>
  </div>
  return <FarmPage title="农事记录" description="按卡号核对作业、地块和时间，保留每次核验的依据。" action={<Link className="primary-inline" to="?view=visits">田间作业回访 <ArrowUpRight size={16}/></Link>}>
    <Stats items={[{ label: '原始事件', value: records.length, detail: '开工、收工与具体作业' }, { label: '待核验', value: records.filter(r => r.status === '待核验').length, detail: '同步后由运营人员核实' }, { label: '定位待确认', value: records.filter(r => r.accuracy === null || r.accuracy > 30).length, detail: '无定位或误差>30m' }, { label: '已核验', value: records.filter(r => r.status === '已核验').length, detail: '内部核验不等于品质认证' }]}/>
    <Panel title="事件台账" caption="核验时请同时核对田间记录和交接单。">
      {cardId && <div className="farm-toolbar"><strong>农事卡 {cardId}</strong><button className="farm-link" onClick={() => { const next = new URLSearchParams(params); next.delete('card'); setParams(next) }}>清除卡号筛选</button><Link className="farm-link" to={centerPath('production', 'cards')}>回到卡片台账</Link></div>}
      <div className="farm-toolbar"><SearchField value={query} onChange={setQuery} placeholder="搜索事件、卡号、农户或作业"/><label>核验状态<select value={status} onChange={e => { const next = new URLSearchParams(params); if (e.target.value === '全部') next.delete('status'); else next.set('status', e.target.value); setParams(next) }}>{['全部', '待核验', '已核验', '已驳回'].map(s => <option key={s}>{s}</option>)}</select></label><label className="farm-check"><input type="checkbox" checked={onlyAbnormal} onChange={e => setOnlyAbnormal(e.target.checked)}/>仅定位异常</label>{params.get('plot') && <button className="farm-link" onClick={() => setParams({})}>清除地块筛选</button>}</div>
      <Table headers={['事件 / 时间', '农户 / 卡片', '作业 / 来源', '地块 / 定位', '同步', '核验状态', '操作']} empty={!rows.length}>{rows.map(r => { const plot = state.plots.find(p => p.id === (r.review?.plotId || r.plotId)); return <tr key={r.id}><td><strong>{r.id}</strong><small>{r.at}</small></td><td>{r.farmer}<small>{r.cardId}</small></td><td><strong>{r.operation}</strong><small>{r.source}</small></td><td>{plot?.name || '待匹配'}<small className={r.accuracy === null || r.accuracy > 30 ? 'farm-amber' : ''}>{r.accuracy === null ? '无有效GNSS定位' : `定位精度 ±${r.accuracy}m`}</small></td><td><Tag tone={r.synced ? 'gray' : 'amber'}>{r.synced ? '已同步' : '待同步'}</Tag></td><td><Tag tone={r.status === '已核验' ? 'green' : r.status === '已驳回' ? 'red' : 'amber'}>{r.status}</Tag></td><td><button className="farm-link" onClick={() => setSelected(r)}><ShieldCheck size={14}/>{r.status === '待核验' ? '核验记录' : '查看留痕'}</button></td></tr> })}</Table>
    </Panel>
    {selected && <RecordReview record={state.records.find(r => r.id === selected.id)!} onClose={() => setSelected(null)}/>}
  </FarmPage>
}

function RecordReview({ record, onClose }: { record: FarmRecord; onClose: () => void }) {
  const { state, commit } = useFarm()
  const canSync = state.cards.some(card => card.id === record.cardId && card.status === '已激活')
  const [plotId, setPlotId] = useState(record.review?.plotId || record.plotId)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  function decide(approve: boolean) {
    if (reason.trim().length < 5) return setError('请填写至少5个字的核验依据')
    if (approve && !record.synced) return setError('请先同步记录再核验')
    if (commit({ type: 'reviewRecord', id: record.id, plotId, reason, approve })) onClose()
  }
  return <Modal title={`${record.id} · 记录核验`} onClose={onClose}><div className="farm-form"><div className="farm-note"><MapPin size={16}/>原始地块 {record.plotId} · {record.operation} · {record.at} · {record.source}</div>
    {!record.synced && <div className="farm-warning">
      {canSync ? <>核验前请先同步这张卡关联的全部待同步记录。<button type="button" className="farm-link" onClick={() => {
        if (!commit({ type: 'sync', id: record.cardId })) setError('同步未完成，请核对当前卡片状态。')
        else setError('')
      }}>同步关联记录（演示）</button></> : <>卡片尚未激活或已挂失。<Link className="farm-link" to={centerPath('production', 'cards')}>核对卡片状态</Link></>}
    </div>}
    {error && <p role="alert" className="farm-warning">{error}</p>}
    {record.status === '待核验' ? <><PlotSelect value={plotId} onChange={setPlotId} label="确认工作地块"/><label>核验依据 / 纠偏原因<textarea rows={4} value={reason} onChange={e => setReason(e.target.value)} placeholder="例如：向农户核实边界和作业情况；保留原始位置" maxLength={500}/></label><div className="farm-modal-actions"><button className="secondary-button" onClick={() => decide(false)}>驳回记录</button><button className="primary-inline" onClick={() => decide(true)} disabled={!record.synced}>核验通过</button></div></> : <div className="farm-detail-list"><div><span>结果</span><strong>{record.status}</strong></div><div><span>说明</span><strong>{record.review?.reason || '演示种子数据，未提供核验附件'}</strong></div><div><span>核验地块</span><strong>{record.review?.plotId || record.plotId}</strong></div></div>}
    <Link className="farm-link" to={`/production?plot=${plotId}`} onClick={onClose}>查看生产档案 →</Link></div></Modal>
}
