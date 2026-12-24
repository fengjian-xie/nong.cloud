import { useId } from 'react'

export function TrackerSketch(){
  const id=useId().replace(/:/g,'')
  return <svg viewBox="0 0 320 218" role="img" className="xt-sketch" aria-label="乡桥 XQ-T1 圆形蓝牙纽扣概念图，森林绿顶盖、米白底面，无屏幕、无按键、无充电口">
    <defs>
      <linearGradient id={id+'top'} x1=".18" x2=".85" y1="0" y2=".94">
        <stop stopColor="#6a865c"/><stop offset=".4" stopColor="#385834"/><stop offset="1" stopColor="#1a301b"/>
      </linearGradient>
      <linearGradient id={id+'rim'}>
        <stop stopColor="#a1b191"/><stop offset=".17" stopColor="#fff9e4"/><stop offset=".85" stopColor="#ede1c5"/><stop offset="1" stopColor="#c2bca4"/>
      </linearGradient>
      <radialGradient id={id+'shadow'}><stop stopOpacity=".52"/><stop offset="1" stopOpacity="0"/></radialGradient>
    </defs>
    <ellipse cx="165" cy="146" rx="130" ry="70" fill={'url(#'+id+'shadow)'}/>
    <g transform="translate(160 105) rotate(-12)">
      <path d="M-92 -4H92V17a92 63 0 0 1-184 0Z" fill={'url(#'+id+'rim)'}/>
      <ellipse rx="92" ry="63" cy="-1" fill="#101f12"/>
      <path d="M-92 -17H92V-4a92 63 0 0 1-184 0Z" fill="#1c341f"/>
      <ellipse rx="92" ry="63" cy="-17" fill={'url(#'+id+'top)'} stroke="#91a57d" strokeWidth="1.3"/>
      <image href="/brand/xiangqiao-vi-mark.svg" x="-42" y="-48" width="88" height="59" style={{filter:'brightness(0) invert(1)'}}/>
    </g>
    <path d="M53 188v12m0 -6h71m72 0h71m0 -6v12" stroke="#f7efdd" strokeOpacity=".5" fill="none"/>
    <text x="160" y="199" textAnchor="middle" fill="#f7efdd" fontSize="14">Ø 22 mm</text>
  </svg>
}
