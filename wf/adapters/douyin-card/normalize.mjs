import { digest } from '../../core/state.mjs'

const pick = (d, keys) => Object.fromEntries(keys.filter(k => ['string','number','boolean'].includes(typeof d?.[k])).map(k=>[k,d[k]]))
const strings = a => Array.isArray(a) ? a.filter(v => typeof v === 'string') : []
function reasons(x) {
  if (!x) return []
  if (Array.isArray(x)) return x.flatMap(reasons)
  if (typeof x === 'string') {
    if (/^\s*[{[]/.test(x)) { try { return reasons(JSON.parse(x)) } catch { return [] } }
    return [x]
  }
  if (x.reject_tip) return [(x.tag_name ? `【${x.tag_name}】` : '')+x.reject_tip]
  return ['reject_reason_list','reasons','reason','message','detail','failReason','description'].flatMap(k=>reasons(x[k]))
}
function version(v) {
  if (!v) return null
  const at = v.operateTime
  return {...pick(v,['codeVersion','commitId','publishVersion','showVersion','status','versionId','operateTime']),
    at:/^\d{10}$/.test(at) ? new Date(+at*1000).toISOString() : at,
    reasons:[...new Set(reasons([v.audit?.scenes,v.audit?.baseIssues,v.failDetail,v.failReason]))]}
}
function precheck(d) {
  const p = d.precheckReceipt || {}
  const pending=p.pendingCloudRules ?? d.pendingCloudRules ?? []
  const date=x=>/^\d{10}(\d{3})?$/.test(x)?new Date(Number(x)*(String(x).length===10?1000:1)).toISOString():typeof x==='string' && Number.isFinite(Date.parse(x))?new Date(x).toISOString():undefined
  return {...pick(p,['codeVersion','commitId','directEligible','scriptPassed']), at:date(p.issuedAt ?? p.at ?? p.createdAt), validUntil:date(p.validUntil ?? p.expiresAt),
    pendingCloudRules:Array.isArray(pending)?pending.map(x=>typeof x==='string'?x:'未识别的云规则'):['未识别的云规则'], skippedLegacyRules:strings(d.skippedLegacyRules ?? p.skippedLegacyRules)}
}
export function normalize(id,d) {
  let data = pick(d,['projectId','conversationId','codeVersion','commitId','status'])
  let privateOutput
  const bad = () => ({ok:false,error:{code:'UNKNOWN_SCHEMA',message:`无法核对 ${id} 回执字段`}})
  switch(id) {
    case 'upgradeCheck':
      if (!d.current || !d.latest || typeof d.updateAvailable !== 'boolean') return bad()
      data=pick(d,['current','latest','updateAvailable']); break
    case 'project.list': {
      if (!Array.isArray(d.projects) || ![d.total,d.page,d.pageSize].every(Number.isSafeInteger) ||
          d.projects.some(p=>!/^card_\d+_ext$/.test(p?.id) || typeof p.name!=='string' || !Number.isFinite(Date.parse(p.updatedAt)))) return bad()
      data={...pick(d,['total','page','pageSize']),projects:d.projects.map(p=>pick(p,['id','name','updatedAt']))}; break
    }
    case 'project.status': {
      const {changed,deleted} = d.unsynced || {}
      if (!d.projectId || ![changed,deleted,d.conflicts].every(Array.isArray) || typeof d.pendingCommit !== 'boolean') return bad()
      data={...data,changed:strings(changed),deleted:strings(deleted),conflicts:d.conflicts.map(c=>typeof c==='string'?c:c.path||'冲突'),pendingCommit:d.pendingCommit,loggedIn:d.loggedIn,sandboxOnline:d.sandboxOnline}
      if (changed.length!==data.changed.length || deleted.length!==data.deleted.length) return bad()
      break
    }
    case 'meta.read':
      if (!d.projectId) return bad()
      data={...data,title:d.appName,summary:d.summary,aliases:strings(d.searchAlias),tags:strings(d.searchTag),visibility:d.visibility,
        workStatus:d.workStatus,association:d.workAssociation?.status,coverEditable:d.coverEditable,icon:!!d.appIcon,cover:!!d.coverUrl,
        iconHash:digest(d.appIcon||''),coverHash:digest(d.coverUrl||'')}
      data.fingerprint=digest(JSON.stringify(data))
      // 旧门禁指纹不变；仅保留字段的三态，不把平台地址写入回执。
      data.configured=Object.fromEntries(['appName','summary','appIcon','coverUrl','searchAlias','searchTag'].map(key=>{
        const v=d[key]
        if (!Object.hasOwn(d,key)) return [key,null]
        if (v===null) return [key,false]
        if (key.startsWith('search')) return [key,Array.isArray(v)&&v.every(s=>typeof s==='string')?v.length>0:null]
        if (typeof v!=='string') return [key,null]
        if (!v.trim()) return [key,false]
        if (key==='appIcon'||key==='coverUrl') {
          try {const u=new URL(v); if(u.protocol!=='https:'||u.username||u.password||u.pathname==='/') return [key,null]} catch {return [key,null]}
        }
        return [key,true]
      }))
      break
    case 'channel': {
      if (!d.projectId || !Array.isArray(d.blockingReasons)) return bad()
      const blocked=strings(d.blockingReasons)
      if (blocked.length!==d.blockingReasons.length) return bad()
      const missing = r => /^(提交前请先运行 interest-card-cli precheck 完成本地预检|未预检|CARD_PRECHECK_REQUIRED)$/.test(r)
      data={...data,channel:d.publishChannel,canSubmit:d.canSubmit,canConfirm:d.canConfirm,blocking:blocked,
        needsPrecheck:blocked.some(missing),otherBlocks:blocked.filter(r=>!missing(r)),precheck:precheck(d),checks:d.checks?.map(c=>pick(c,['key','ok','severity']))}
      break
    }
    case 'review.watch': case 'review.status':
      if (!d.projectId || !Array.isArray(d.versions) || typeof d.inFlight !== 'boolean') return bad()
      data={...data,submissions:d.versions.map(version),total:d.total,inFlight:d.inFlight,online:version(d.onlineVersion),
        onlineIssue:d.onlineIssueUnavailable || !('onlineIssue' in d) ? '未查到' : d.onlineIssue === null ? null : reasons(d.onlineIssue).join('；') || '平台有线上提示，请核实'}; break
    case 'task.status':
      if (!('task' in d)) return bad()
      data.task=d.task ? pick(d.task,['taskId','status','codeVersion','commitId','publishTime']) : null; break
    case 'metrics':
      if (!Array.isArray(d.metrics)) return bad()
      data={...data,...pick(d,['startDate','endDate','empty','todayDate','todayUnavailable','dailyUnavailable','view','published','entrance']),
        today:Array.isArray(d.today)?d.today.map(m=>pick(m,['title','name','value','unit','hasData'])):[],
        metrics:d.metrics.map(m=>pick(m,['title','name','group','actualValue','value','hasData','unit','contrast']))}; break
    case 'logs': data={...data,...pick(d,['matched','count','truncated']),dev:pick(d.dev,['scriptRunning','ready','webPortListening','cardPortListening','serverPortListening'])}; break
    case 'verify': {
      const lines=(d.stdout||'').split(/\r?\n/).filter(x=>/\bskipp(?:ed|ing)\b|跳过/i.test(x))
      // 纯本地卡（server_deploy_mode=none、无网络域服务）平台必然跳过数据库初始化，属预期而非隐患；真实项目数据跳过仍要求核实
      const benign = x => x.includes('Card data is packaged locally; skipping') || /No open-domain business server; skipping database initialization/.test(x)
      const skipped = strings(d.skipped).concat(lines.filter(x=>!benign(x)).map(x=>x.slice(0,150)))
      data={...data,full:d.full,exitCode:d.exitCode,passed:d.exitCode===0 && d.status==='completed',skipped,localDataProbeSkipped:lines.some(x=>x.includes('Card data is packaged locally; skipping'))}; break
    }
    case 'sync.push': data.committed=d.committed; data.commitError=!!d.commitError; break
    case 'precheck': data.precheck=precheck(d); break
    case 'submit':
      if (d.status==='awaiting_confirmation') privateOutput={confirmUrl:d.confirmUrl,confirmId:d.confirmId,userMessage:d.userMessage}
      data={...data,...pick(d,['publishVersion','showVersion','mode','scene'])}; break
    case 'share': case 'preview': privateOutput=pick(d,['qrImagePath','kind','expiresAt','expiresAtText','validUntil']); break
    case 'assets.transfer': case 'assets.buildBackground': privateOutput=pick(d,['url','baseColor']); data.uploaded=!!d.url; if(typeof d.url==='string' && d.url) data.urlHash=digest(d.url); break
    case 'domain.list': case 'privacy.get': case 'cloud.status':
      data={...data,...pick(d,['enabled','configured','status','count','ready','initialized'])}; break
    default:
      if (id.startsWith('cover.')) data={...data,...pick(d,['candidatePath','candidateJsonPath','recommendedReferencePath','outpaintGuidePath','inspectImagePath','coverEditable','approved'])}
      if (id.startsWith('browser.')) {
        data.artifacts=(d.artifacts || []).map(a=>a.path).filter(Boolean)
        data.confirmed=d.outcome==='confirmed' && !!d.expect?.length && d.expect.every(x=>x.ok===true)
        const info=d.data||d
        if (Array.isArray(info.logs) && !info.logsTruncated && !info.collector?.dropped) data.errors=info.logs.length
      }
  }
  return {ok:true,data,privateOutput}
}
