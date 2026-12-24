import { ArrowUpRight } from 'lucide-react'
import { catalogue, farming, type Channel } from './catalogue'
import './catalogue.css'

export function ServiceOverview({open,enabled}:{open:(id:Channel)=>void;enabled:Channel[]}){
  function link(id:Channel){
    const {Icon,name,caption}=catalogue[id],allowed=enabled.includes(id)
    return <button type="button" key={id} disabled={!allowed} aria-label={name} onClick={()=>open(id)}>
      <Icon size={24} strokeWidth={1.7}/><span><strong>{name}</strong><small>{allowed?caption:'当前身份未开通'}</small></span><ArrowUpRight size={15}/>
    </button>
  }
  return <div className="cx-home">
    <section className="sv-catalog" id="farm-services">
      <h2>农事服务</h2>
      <div>{farming.map(link)}</div>
    </section>
    <section className="sv-catalog sv-supply" id="agri-supply">
      <h2>农产品供应链</h2>
      {link('supply')}
    </section>
  </div>
}
