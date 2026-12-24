import { useState } from 'react'
import { RotateCw } from 'lucide-react'
import front from './farm-card-front.svg?inline'
import back from './farm-card-back.svg?inline'
import './farm-card.css'

type FarmCardProps = {
  frontImage?: string
  cardId?: string
}

export function FarmCard({ frontImage = front, cardId }: FarmCardProps) {
  const [flipped, setFlipped] = useState(false)
  const label = cardId ? `农事卡 ${cardId}` : '农事卡样卡'
  const action = flipped ? '翻回正面' : '翻看背面'
  return (
    <button
      type="button"
      className="farm-card-flip"
      data-side={flipped ? 'back' : 'front'}
      aria-label={`${label}，${flipped ? '背面持卡说明，身份识别与农事交接，在乡桥小程序查看作业记录' : '正面'}，${action}`}
      onClick={() => setFlipped(value => !value)}
    >
      <span className="farm-card-surface">
        <img src={frontImage} alt="" width="856" height="540" draggable={false}/>
        <img src={back} alt="" width="856" height="540" draggable={false}/>
      </span>
      <span className="farm-card-hint">
        <RotateCw aria-hidden="true" size={16}/>{action}
      </span>
    </button>
  )
}
