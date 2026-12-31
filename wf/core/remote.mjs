import { check, day, devices, digest, inside, now, works, text, write, locked, stage, move, event } from './state.mjs'
import { archive } from './receipt.mjs'

export async function adapter(name) {
  check(/^[a-z][a-z0-9-]*$/.test(name), '平台名不合法')
  return import(`../adapters/${name}/index.mjs`)
}
export function findings(r) {
  const {status:s, meta:m, channel:c} = r
  const items=[]
  if (r.stale) items.push(`平台状态未核实：${r.stale}`)
  if (s?.conflicts.length) items.push(`冲突 ${s.conflicts.length} 处`)
  if (s?.pendingCommit) items.push('有待提交变更')
  const count=(s?.changed.length||0)+(s?.deleted.length||0)
  if (count) items.push(`未同步 ${count} 处`)
  if (m) {
    if (!m.title) items.push('缺名称')
    if (!m.summary) items.push('缺简介')
    if (!m.icon) items.push('缺图标')
    if (!m.cover && m.coverEditable===true) items.push('缺封面')
  }
  if (r.inFlight) items.push('审核正在进行')
  if (r.task) items.push('存在发布任务')
  if (r.pending) items.push(r.pending.status==='awaiting_confirmation' ? '平台待确认，尚未送审' : '提交结果待核实，禁止重发')
  if (c?.needsPrecheck && (!r.onlineVersion || r.online?.commitId !== r.commitId || count)) items.push('未预检')
  return items
}
export function repair(reason) {
  if (/UGC|准入|受限服务/i.test(reason)) return 0
  if (/名称|图标|简介|封面|标题/.test(reason)) return 5
  if (/素材|音频|图片/.test(reason)) return 2
  return 3
}
async function rejections(w,versions) {
  const failed = versions.filter(v => v.status==='failed' && v.reasons.length)
  if (!failed.length) return
  await locked('rejections',()=>{
    const file=inside(works,'_rejections.md')
    let content=text(file)
    for (const v of failed) for (const reason of v.reasons) {
      const id=digest(JSON.stringify([w.slug,v.publishVersion,reason])).slice(0,12)
      if (content.includes(id)) continue
      const msg=reason.replaceAll('|','\\|').replaceAll('<','&lt;').replace(/[\r\n]/g,' ')
      content+=`| ${id} | ${w.slug} ${v.publishVersion || v.codeVersion} | ${msg} | 审核回执 | S${repair(reason)} 复核 |\n`
    }
    if (content!==text(file)) write(file,content)
  })
}
export function snapshot(r) {
  return digest(JSON.stringify([r.status?.projectId,r.targetCodeVersion,r.commitId,r.meta?.fingerprint,r.inFlight,r.submissions?.[0]?.versionId,r.submissions?.[0]?.status,r.task,r.status?.changed,r.status?.deleted]))
}
export const matches = (v,t) => !!(v && t && (v.codeVersion || v.commitId) && (!v.codeVersion || v.codeVersion===t.targetCodeVersion) && (!v.commitId || v.commitId===t.commitId))
export function client(api) {
  let version
  async function call(w,id,options={}) {
    version ??= api.execute(w,'upgradeCheck')
    const tool = await version
    if (!w.tool || w.tool.checkedOn!==day() || id==='upgradeCheck' || w.tool.ok!==tool.ok || w.tool.latest!==tool.data?.latest || w.tool.current!==tool.data?.current) {
      const receipt=archive(w,'upgradeCheck',tool)
      w.tool={...receipt.data,ok:tool.ok,checkedOn:day(),ref:receipt.ref}
    }
    check(tool.ok,tool.error?.message || 'CLI 不可用',tool.error?.code)
    check(tool.data.updateAvailable===false && tool.data.current===tool.data.latest,'需要作者先升级 CLI 并重读技能','OUTDATED')
    if (id==='upgradeCheck') return tool
    const result=await api.execute(w,id,options)
    if (result.ok && ['assets.transfer','assets.buildBackground'].includes(id) && /^[a-f0-9]{64}$/.test(options.sourceSha256)) {
      result.data={...result.data,sourceSha256:options.sourceSha256}
    }
    const receipt=archive(w,id,result)
    check(result.ok, [result.error?.message,result.error?.hint].filter(Boolean).join('；') || '平台请求失败',result.error?.code)
    return {...receipt,privateOutput:result.privateOutput}
  }
  async function refresh(w,{initial=false,metrics=false,runtime=false}={}) {
    const prev=w.release
    const refs={}
    async function get(id,options) {
      const receipt=await call(w,id,options)
      refs[id]=receipt.ref
      return receipt.data
    }
    try {
      check(api.inspect(w).bound,'目录与账本不匹配或绑定重复','BINDING_MISMATCH')
      const status=await get('project.status',{runtime})
      check(status.projectId===w.projectId && status.loggedIn!==false,'请核实平台登录与项目')
      const meta=await get('meta.read')
      const channel=await get('channel')
      const review=await get('review.status')
      const {task}=await get('task.status')
      const r={status, meta, channel, ...review, task, refs, checkedAt:now(), checkedOn:day(),
        targetCodeVersion:channel.codeVersion,commitId:channel.commitId,onlineVersion:review.online?.publishVersion||null,coverEditable:meta.coverEditable}
      if (prev.precheckReceipt?.fingerprint===snapshot(r) && channel.precheck?.commitId===r.commitId) r.precheckReceipt=prev.precheckReceipt
      if (prev.checkedAt && (prev.targetCodeVersion!==r.targetCodeVersion || prev.commitId!==r.commitId)) {
        for(const key of ['S3','S4','S5','S6']) if(w.gates[key]) w.gates[key].invalidatedAt ??= now()
        if(w.verify) w.verify.invalidatedAt ??= now()
        if(w.tests) w.tests.invalidatedAt ??= now()
        w.unverified=devices.map(d=>`真机${d}`)
      }
      if (prev.pending) {
        const found=r.submissions.find(v=>v.versionId && matches(v,prev.pending) && !prev.pending.before.includes(v.versionId))
        if (!found) r.pending=prev.pending
        else {
          r.tracking={...prev.pending,versionId:found.versionId}
          if(stage(w.stage)===6) {
            w.gates.S6={pass:true,at:now(),blocking:[],evidence:[r.tracking.ref,refs['review.status']].filter(Boolean)}
            move(w,7,'已查到本次送审记录')
          }
        }
      } else if (prev.tracking) r.tracking=prev.tracking
      w.release=r
      await rejections(w,review.submissions)
      if (initial) {
        const last=r.submissions[0]
        if (r.inFlight && last) r.tracking={targetCodeVersion:last.codeVersion,commitId:last.commitId,versionId:last.versionId,ref:refs['review.status']}
        const i=r.inFlight || task ? 7 : last?.status==='failed' ? repair(last.reasons.join(' ')) : r.onlineVersion ? 8 : meta.title || meta.icon || meta.summary ? 5 : 3
        if (i!==stage(w.stage)) move(w,i,'首次扫描平台记录')
      } else if (stage(w.stage)===7 && r.tracking) {
        const v=r.submissions.find(x=>x.versionId===r.tracking.versionId && matches(x,r.tracking))
        if (v?.status==='failed' && v.reasons.length) move(w,repair(v.reasons.join(' ')),'目标版本驳回，回到最小修复阶段')
      }
      if (meta.title && !w.brief) w.title=meta.title
      if (!initial && stage(w.stage)===5 && !r.pending && !r.inFlight && !r.task && r.online && matches(r.online,r) && r.submissions[0]?.status==='success' && !status.changed.length && !status.deleted.length && !status.pendingCommit && !status.conflicts.length) {
        move(w,8,'已查到与当前候选一致的外部发布记录')
      }
      w.release.issues=findings(r)
      event(w,'refresh','已核对工程、资料、候选、审核及定时任务',refs.channel)
    } catch(e) {
      w.release.stale=e.code || 'READ_FAILED'
      w.release.issues=findings(w.release)
      throw e
    }
    if (metrics) await recordMetrics(w)
  }
  async function recordMetrics(w) {
    const m=await call(w,'metrics')
    w.metrics=w.metrics.filter(s=>s.date!==day())
    w.metrics.push({date:day(),at:m.at,ref:m.ref,...m.data})
    return m
  }
  return {api,call,refresh,recordMetrics}
}
