import { NewsSection } from './NewsSection'
import { SocialLinks } from './SocialLinks'
import { connectedMode } from '../connected/client'
import './records.css'
import { useEffect } from 'react'
import { Navigate, useLocation, useHref } from 'react-router-dom'
import { homeTitle, isHomePreviewPath, businesses, workTask } from './site'
import { CountyPlatformSection } from './CountyPlatformSection'
import { GiLibrarySection } from './GiLibrarySection'
import { CardSection } from './CardSection'
import { MembersSection } from './MembersSection'
import { StandardsSection } from './StandardsSection'
import { BrandLockup } from '../brand/BrandLockup'
import './home.css'

const resources = [
  ['地标产品库', '#crop-library'], ['农事记录', '#business'], ['农事记录卡', '#card'],
  ['加入乡桥', '#join'], ['乡桥云农场', 'https://nc.nong.cloud/'],
  ['乡桥动态', '#news'], ['合作伙伴', '#members'], ['农事作业标准', '#standards'],
] as const

export default function HomeSite() {
  const { pathname, hash } = useLocation()
  const preview = isHomePreviewPath(pathname)
  const work = preview ? '/work-preview/' : location.protocol==='file:'?'http://127.0.0.1:4328/platform':'https://work.nong.cloud/'
  const home = useHref(preview ? '/home-preview' : '/')
  const resource = resources.find(([, href]) => href === hash)
  useEffect(() => {
    const previous = document.title
    document.title = resource ? resource[0] + ' · ' + homeTitle : homeTitle
    return () => { document.title = previous }
  }, [resource])
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' }) }, [hash])
  if (!['/', '/home-preview', '/home-preview/'].includes(pathname)) return <Navigate to={preview ? '/home-preview' : '/'} replace/>
  return <div className="xq-home">
    <a className="xq-skip" href="#main">跳转至主内容</a>
    <header className="xq-header"><div className="xq-wrap xq-header-inner">
      <a href={home} className="xq-brand" aria-label="乡桥农事中心首页"><BrandLockup/></a>
      <nav className="field-nav" aria-label="主要导航">
        <a href={home} aria-current={!resource && !['#agriculture','#supply'].includes(hash) ? 'page' : undefined}>县域首页</a>
        {[['农事服务','#agriculture'],['产地交付','#supply'],['地标产品库','#crop-library'],['加入乡桥','#join']].map(([label,href]) => <a key={href} href={href.startsWith('https:') ? (preview ? '/cloud-preview' : location.protocol==='file:'?'http://127.0.0.1:4328/cloud-preview':href) : href} aria-current={href === hash ? 'page' : undefined}>{label}</a>)}
      </nav>
      <a className="xq-text-button" href={resource ? home : work}>{resource ? '返回县域首页' : '进入工作台'} →</a>
    </div></header>
    <main id="main">
      <div hidden={Boolean(resource)}><CountyPlatformSection section={hash}/></div>
      {hash === '#crop-library' && <GiLibrarySection/>}
      {hash === '#news' && <><NewsSection preview={preview}/><div className="xq-wrap"><SocialLinks preview={preview}/></div></>}
      {hash === '#card' && <CardSection preview={preview}/>}
      {(hash === '#members' || hash === '#join') && <MembersSection/>}
      {hash === '#standards' && <StandardsSection/>}
      {hash === '#business' && <section id="business" className="xq-wrap xq-section"><div className="xq-section-heading"><h1>农事记录</h1>
        <p>农户照常作业，家人、合作社或农服队只补充设备无法判断的细节。</p></div>
        <div className="xq-record-steps">
          <article><span>01</span><h2>进地，自动留痕</h2><p>把定位器装在喷雾器上。同一地块的连续作业合成一条记录。零出液不派单，流量缺失保留待核。</p></article>
          <article><span>02</span><h2>收工，按授权交接</h2><p>地块持有人可预先指定一位代办人。设备、地块都匹配时自动交接，无需每趟扫码或打卡。</p></article>
          <article><span>03</span><h2>有疑问，再核实</h2><p>按桶记录实际加水量和每种产品的用量。购药凭据只作线索，无法确认就留空，修改保留历史版本。</p></article>
        </div>
        <div className="xq-record-links">
          <a href={preview?(connectedMode?'/?view=visits':'/field?role=farmer'):location.protocol==='file:'?'http://127.0.0.1:4328/field?role=farmer':work+'?view=records'}>进入作业台账 →</a>
          <a href={workTask('cost-survey',preview)}>农产品成本调查 →</a>
          <a href={workTask('local-cost',preview)}>地方特色成本调查专题 →</a>
          {preview && <><a href="/fence">地图划块 →</a><a href="/capture">查看采集演示 →</a><a href="/platform">全部服务入口 →</a></>}
        </div>
        <div className="xq-platform-list">
          {businesses.map((item, i) => <article className="xq-platform-row" key={item.name}>
            <h2>{item.name}</h2>
            <div><h3>{item.title}</h3><p>{item.description}</p>{i===0 && <p>{item.detail}</p>}</div>
            <a href={['#card','#agriculture',preview?'/cloud-preview':'https://nc.nong.cloud/','#supply'][i]}>
              {['查看农事卡','查看农事服务','浏览云农场','查看产地交付'][i]} →
            </a>
          </article>)}
        </div>
      </section>}
    </main>
    <footer className="xq-footer"><div className="xq-wrap"><nav className="xq-resource-nav" aria-label="底部导航">{resources.map(([name, href]) => <a key={name} href={href.startsWith('https:') ? (preview ? '/cloud-preview' : location.protocol==='file:'?'http://127.0.0.1:4328/cloud-preview':href) : href} aria-current={hash === href ? 'page' : undefined} target={href.startsWith('https:') ? '_blank' : undefined} rel={href.startsWith('https:') ? 'noopener noreferrer' : undefined}>{name}</a>)}</nav><p>乡桥农业有限公司 · 县域农事与产地交付服务商</p></div></footer>
  </div>
}
