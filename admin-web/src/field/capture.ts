/** Closed-polygon sample replay in a local plot coordinate system. No GPS is uploaded. */
export type Point = readonly [number, number]
export type Observation = { at: number; pos: Point; ml: number | null }
export type Session = { first: number; last: number; ml: number | null; segments: Point[][] }
export const boundary: Point[] = [[63,70],[380,34],[435,193],[113,236]]
export function inside([x,y]: Point, fence: Point[]) {
  let ok = false
  for (let i=0, j=fence.length-1; i<fence.length; j=i++) {
    const [a,b]=fence[i], [c,d]=fence[j]
    if ((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) ok = !ok
  }
  return ok
}
// One plot + device per call. ml is the increment of this sample, not the tank size.
// A gap splits a session. Out-of-fence samples never contribute to its measured volume.
export function aggregate(samples: Observation[], fence: Point[], gapMs=10*60000): Session[] {
  const sessions: Session[] = []
  const points = new Map<number,Observation>()
  for (const sample of samples) {
    const { at, pos, ml } = sample
    if (!Number.isSafeInteger(at) || !pos.every(Number.isFinite) || (ml!==null && (!Number.isSafeInteger(ml) || ml<0))) throw Error('采样时间、位置或出液量无效')
    const old = points.get(at)
    if (old && (old.ml!==ml || old.pos[0]!==pos[0] || old.pos[1]!==pos[1])) throw Error('同一时刻出现冲突采样，需核实')
    points.set(at, sample)
  }
  let previousInside=false
  for(const {at,pos,ml} of [...points.values()].sort((a,b)=>a.at-b.at)) {
    if (!inside(pos,fence)) { previousInside=false; continue }
    let s=sessions.at(-1)
    if (!s || at-s.last>gapMs) {
      s={first:at,last:at,ml:0,segments:[]}
      sessions.push(s)
      previousInside=false
    }
    if (!previousInside) s.segments.push([])
    s.segments.at(-1)!.push(pos)
    s.last=at
    s.ml=s.ml===null || ml===null ? null : s.ml+ml
    previousInside=true
  }
  return sessions
}
export const scenarios = ['检测到出液','经过地块','流量缺失'] as const
export function fixture(mode: number, start: number): Observation[] {
  const path: Point[] = [[12,81],[97,85],[199,75],[281,65],[364,55],[427,51],[384,112],[300,120],[220,131],[108,144],[55,150],[126,203],[215,191],[317,179],[398,166],[474,158]]
  return path.map((pos,i)=>({pos,at:start+i*120000,ml:mode===1?0:mode===2&&i===8?null:1050}))
}
