import { matches } from '../../core/remote.mjs'
export function run({w,blocking,evidence}) {
  const r=w.release
  if (r.pending || !r.tracking || !r.submissions.some(v=>matches(v,r.tracking) && v.versionId===r.tracking.versionId)) blocking.push(r.pending?.status==='awaiting_confirmation'?'平台待确认，尚未送审':'尚未查到目标送审记录')
  if (r.tracking?.ref) evidence.push(r.tracking.ref)
}
