import { matches } from '../../core/remote.mjs'
export function run({w,blocking,evidence}) {
  const r=w.release, target=r.tracking||r
  const v=r.submissions.find(x=>matches(x,target) && (!target.versionId || x.versionId===target.versionId))
  if(v?.status!=='success' || r.inFlight || r.task || r.pending || !matches(r.online,target)) blocking.push(`目标未确认发布成功：${v?.status||'未查到'}`)
  if(r.refs?.['review.status']) evidence.push(r.refs['review.status'])
  return {status:v?.status,reasons:v?.reasons}
}
