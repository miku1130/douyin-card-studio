import { day } from '../../core/state.mjs'
export function run({w,blocking,evidence}) {
  const snapshot=w.metrics.find(m=>m.date===day())
  if (!snapshot?.ref || !Array.isArray(snapshot.metrics)) blocking.push('缺今日运营回执')
  else evidence.push(snapshot.ref)
  return {date:snapshot?.date,count:snapshot?.metrics?.length,empty:snapshot?.empty}
}
