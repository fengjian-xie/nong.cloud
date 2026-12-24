import './brand.css'

type BrandLockupProps = { context?: string; domain?: string; reverse?: boolean; stacked?: boolean }

/** Use the supplied VI lockup unchanged; product names live outside the logo. */
export function BrandLockup({ context, domain, reverse = false, stacked = false }: BrandLockupProps) {
  return <span className={`vi-lockup${reverse ? ' vi-reverse' : ''}${stacked ? ' vi-stacked' : ''}`}>
    <img className="vi-lockup-image" src={`${import.meta.env.BASE_URL}brand/xiangqiao-vi-lockup${reverse ? '-reverse' : ''}.svg`} alt="乡桥农业" width="684" height="230"/>
    {context ? <span className="vi-site-context"><strong>{context}</strong>{domain ? <small>{domain}</small> : null}</span> : null}
  </span>
}

export function BrandMark({ reverse = false }: { reverse?: boolean }) {
  return <img className="vi-mark" src={`${import.meta.env.BASE_URL}brand/${reverse ? 'swallow-white' : 'xiangqiao-vi-mark'}.svg`} width="52" height="38" alt=""/>
}
