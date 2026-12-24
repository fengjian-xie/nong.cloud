import { useState } from 'react'
import { giProducts, giCollection } from './giLibrary'

export function GiLibrarySection() {
  const [query, setQuery] = useState('')
  const rows = giProducts.filter(item => `${item.name}${item.crop}${item.region}`.includes(query.trim()))
  return <section id="crop-library" className="xq-wrap xq-section" aria-labelledby="crop-library-title">
    <div className="xq-section-heading"><h2 id="crop-library-title">地标产品与作物生长库</h2><p>按产品、作物或产地查找。{giCollection.scope}，已核对 {giProducts.length} 条；采集于 {giCollection.collectedAt}。</p></div>
    <label htmlFor="gi-search">搜索产品 / 作物 / 产地</label>
    <input id="gi-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：杨梅、安吉、山东"/>
    <div className="xq-semantic-table" role="region" aria-label="地标产品库" tabIndex={0}><table><caption>产品资料与生长模型覆盖情况</caption><thead><tr><th scope="col">地标产品</th><th scope="col">作物 / 产地</th><th scope="col">生长资料</th><th scope="col">来源</th></tr></thead><tbody>{rows.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{item.crop}<br/>{item.region}</td><td>{item.harvest ?? '暂无可核验采收窗口'}<br/>{item.status}</td><td><a href={item.source} target="_blank" rel="noopener noreferrer">查看原文 ↗</a><br/>{item.sourceDate}</td></tr>)}</tbody></table></div>
    {!rows.length && <p role="status">暂无匹配记录，可更换产品或产地关键词。</p>}
    <p>生长模型按作物、品种、产区、产季建立；缺失阶段留空，采收历史不直接用于预测。地标产品与证书持有主体、当前保护范围另行核验。</p>
    <details><summary>查看采集范围与待补充项目</summary><p>待核对详情：{giCollection.pending.join('、')}。</p><p>另行分类：{giCollection.excluded.join('、')}。</p><a href={giCollection.source} target="_blank" rel="noopener noreferrer">浏览来源目录 ↗</a></details>
  </section>
}
