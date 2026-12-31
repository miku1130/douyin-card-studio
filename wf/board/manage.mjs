import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { base, root, stage, names, load, digest } from '../core/state.mjs'
import { clean } from '../core/receipt.mjs'
import { client, matches, snapshot } from '../core/remote.mjs'
import { ensureRelease, performAction } from '../core/actions.mjs'
import { next } from '../core/next.mjs'
import * as adapter from '../adapters/douyin-card/index.mjs'
import { readRelease, releaseState, releaseCheck, retainConfirmation, continuation, acceptsNavigation } from './release-ops.mjs'
import { bound, requireOK, reviewSummary, platform } from './library.mjs'
import { png } from './sandbox.mjs'
import { day, inside, locked, save, works } from '../core/state.mjs'

const exec=promisify(execFile)
const active=new Set()
const notices={DRIFT:'版本或资料已变化，请重新核对测试及发布准备。',BLOCKED:'发布准备未通过，请检查当前阻塞项。',
  PRECHECK_REQUIRED:'请先对当前版本完成预检。',PENDING_CLOUD:'还有云端规则需要核对，已停止提交。',CHANNEL_BLOCKED:'发布通道尚未就绪。',
  CARD_AUTH_EXPIRED:'请在电脑上重新登录抖音。',CARD_PRECHECK_FAILED:'平台预检未通过，请在电脑上核对规则报告。',
  CARD_WORK_NOT_ADAPTED:'请先完成个人页作品适配。',CARD_PREVIEW_TIMEOUT:'真机预览生成超时。',CARD_WORK_NON_COMPLIANT:'作品不合规，暂时无法发布。'}

export function summary(w) {
  const r=w.release,i=stage(w.stage),m=r.meta||{},s=r.status||{},v=r.submissions||[]
  const current=v.find(x=>['auditing','saving'].includes(x.status))
  const locked=!!(r.pending||r.task||r.inFlight||r.stale)
  const good=k=>!!w.gates[k]?.pass && !w.gates[k].invalidatedAt
  const prepared=!locked && i===6 && good('S4') && good('S5') && w.gates.S5.fingerprint===snapshot(r)
  const p=r.precheckReceipt
  const ready=prepared && p?.fingerprint===snapshot(r) && p?.directEligible && p.scriptPassed && !p.pendingCloudRules?.length && Date.parse(p.validUntil)>Date.now()
  // 浏览器只拿到展示字段与本次操作的版本标识，不能提供项目 ID、任务 ID 或 CLI 参数。
  const revision=digest(JSON.stringify([w.projectId,w.stage,snapshot(r),r.task?.taskId,r.pending?.status,p?.validUntil,m.visibility]))
  return clean({revision,stage:names[i],version:r.targetCodeVersion,description:m.summary,aliases:m.aliases,tags:m.tags,visibility:m.visibility,cover:m.coverEditable===false?'锁定沿用':m.cover?'已配置':'未配置',
    channel:r.channel?.channel,checkedAt:r.checkedAt,review:reviewSummary(r),dirty:(s.changed?.length||0)+(s.deleted?.length||0),
    gates:[good('S4'),good('S5')],allowed:{verify:!locked && i>=3 && i<=5,gate:!locked && [4,5].includes(i),precheck:prepared,submit:!!ready,
      withdraw:!!(r.inFlight && current?.versionId && !r.pending && !r.stale),task:!!r.task?.taskId && !r.stale && !r.pending,visibility:!locked && !!m.visibility,share:!!r.onlineVersion},
    expires:ready?p.validUntil:null,blocked:[...new Set([...(r.issues||[]),...(w.gates['S'+i]?.blocking||[]),...(r.channel?.otherBlocks||[])])].slice(0,12),
    versions:v.slice(0,10).map(({codeVersion,publishVersion,status,at,reasons})=>({codeVersion,publishVersion,status,at,reasons}))})
}
export function argumentsFor(w,op,input) {
  const state=summary(w)
  if(op==='refresh') return ['refresh',w.slug]
  requireOK(input.revision===state.revision,'工作台记录有变化，请重新核对',409)
  if(op==='share') return ['share',w.slug]
  requireOK(input.confirm===w.title,'请准确输入作品名确认操作')
  requireOK(Object.hasOwn(state.allowed,op==='now'||op==='cancel'?'task':op) && state.allowed[op==='now'||op==='cancel'?'task':op],'当前阶段不允许此操作，请先刷新状态并核对阻塞项',409)
  switch(op) {
    case 'gate':return ['gate','s'+stage(w.stage),w.slug]
    case 'verify':return ['verify',w.slug,'--full']
    case 'submit':
      requireOK(input.confirmedTitle===w.title&&input.confirmedVersion===state.version&&typeof input.checkedAt==='string','请先核对作品名称和发布版本',409)
      return [op,w.slug]
    case 'precheck':return [op,w.slug]
    case 'withdraw': {
      requireOK(typeof input.reason==='string' && /^[\p{L}\p{N} ，。；、]{2,60}$/u.test(input.reason),'请填写 2 到 60 字撤回原因')
      return ['withdraw',w.slug,'--version-id',String(w.release.submissions.find(v=>['saving','auditing'].includes(v.status)).versionId),'--reason',input.reason]
    }
    case 'now':case 'cancel':return [op,w.slug,'--task-id',String(w.release.task.taskId)]
    case 'visibility':return ['visibility',w.slug,'--visibility',state.visibility==='public'?'private':'public']
    default: requireOK(false,'未开放此操作')
  }
}
async function run(args) {
  let stdout
  try {
    ;({stdout}=await exec(process.execPath,[path.join(base,'wf.mjs'),...args,'--json'],{cwd:root,windowsHide:true,timeout:1200000,maxBuffer:8*1024*1024}))
  } catch(e) {stdout=e.stdout}
  let value
  try {value=JSON.parse(stdout)} catch { requireOK(false,'未收到完整回执，请刷新核对原任务，勿重复提交。',502) }
  requireOK(value?.ok!==false,notices[value?.error?.code] || '操作未完成，请在电脑核对工作流回执，勿重复提交。',409)
  return value
}
function checkLocal(w,x,local,writable,confirmation,owner){
  const {st,review,task,meta,channel,version}=x,prev=w.release,p=prev.precheckReceipt
  const observed=prev.pending&&review?.submissions.some(v=>v.versionId&&matches(v,prev.pending)&&!prev.pending.before.includes(v.versionId))
  const pending=observed?null:prev.pending
  const release={...prev,...review,status:st,task,meta,channel,targetCodeVersion:version,commitId:channel?.commitId,checkedOn:day(),pending}
  const blocks=[]
  if(!summary(w).allowed.submit) blocks.push('请刷新原记录并完成当前版本验收和预检')
  if(prev.tracking&&prev.tracking.versionId&&matches({codeVersion:prev.tracking.targetCodeVersion,commitId:prev.tracking.commitId},release))blocks.push('本次送审已登记，请查询原记录')
  try {ensureRelease({...w,release},local,true)} catch(e) {blocks.push(notices[e.code]||'当前候选未通过工作流门禁')}
  if(p?.skippedLegacyRules?.length)blocks.push('存在未核实的跳项')
  const receipt=p&&{candidate:x.candidate,version:p.codeVersion,expires:Date.parse(p.validUntil)}
  const result=releaseCheck({scope:'local',w,id:w.projectId,x,dir:inside(root,w.projectDir),ledger:inside(works,w.slug),
    writable,receipt,pending,blocks,revision:[summary(w).revision,local.fingerprint,w.round,p?.ref],confirmation,consumeCheck:!!confirmation})
  if(pending?.status==='awaiting_confirmation'){
    result.awaitingConfirmation=true
    result.continuation=writable&&!prev.stale&&pending.targetCodeVersion===x.version&&pending.commitId===x.channel?.commitId?continuation('local',w.projectId,w,owner,pending.at,x):null
  }
  return result
}
export async function continueLocal(work,owner,nav,writable){
  requireOK(writable()&&!active.has(work.slug)&&acceptsNavigation('local',work.projectId,work,owner,nav),'无法交接',403)
  return locked(work.slug,async()=>{
    const w=load(work.slug),p=w.release.pending
    requireOK(w.projectId===work.projectId&&bound(w)&&!w.release.stale&&p?.status==='awaiting_confirmation'&&p.targetCodeVersion===nav.version,'原任务已变更',409)
    const x=await readRelease(w.projectId,key=>platform(w,key,key==='project.status'?{runtime:true}:{}))
    requireOK(writable()&&bound(w)&&x.version===p.targetCodeVersion&&x.channel.commitId===p.commitId&&
      !x.review.submissions.some(v=>matches(v,p)&&!p.before.some(n=>String(n)===String(v.versionId))),'原任务待核实',409)
    requireOK(continuation('local',w.projectId,w,owner,p.at,x,nav),'无法恢复确认任务',409)
  })
}
async function submitLocal(work,input,writable){
  return locked(work.slug,async()=>{
    const w=load(work.slug)
    requireOK(bound(w)&&w.projectId===work.projectId,'工程绑定已变更',409)
    argumentsFor(w,'submit',input)
    const svc=client({...adapter,async execute(current,key,opt){
      if(key==='submit')requireOK(writable&&(process.env.STUDIO_WRITES??'enabled')==='enabled','写保护已开启',403)
      requireOK(bound(current),'工程绑定已变更',409)
      const result=await adapter.execute(current,key,opt)
      if(result.ok&&['project.status','review.status','task.status','meta.read','channel'].includes(key))requireOK(result.data.projectId===w.projectId,'官方项目身份不符',409)
      return result
    }})
    svc.beforeSubmit=(current,local)=>{
      const r=current.release
      requireOK(writable&&bound(current)&&input.revision===summary(current).revision,'当前版本或权限已变化',409)
      checkLocal(current,releaseState(current.projectId,{st:r.status,review:r,task:r.task,meta:r.meta,channel:r.channel}),local,writable,input)
    }
    try {return await performAction(w,'submit',{},svc)}
    catch(e){requireOK(false,notices[e.code]||'提交未确认，请刷新原记录并重新核对，勿重复提交。',409)}
    finally {w.next=next(w);w.blocking=w.next.blocking;save(w,'studio.submit','工作台提交状态已复核')}
  })
}
export async function manage(w,input,{writable=false,owner}={}) {
  const op=input.action
  if(op==='info') {
    const state=summary(w)
    if(!writable)for(const key of Object.keys(state.allowed))if(key!=='share')state.allowed[key]=false
    return state
  }
  requireOK(writable||['metrics','refresh','share','releaseCheck'].includes(op),'当前只允许读取',403)
  requireOK(!active.has(w.slug),'此作品仍在操作中，请勿重复请求。',409)
  active.add(w.slug)
  try {
    if(op==='metrics') {
      const {today,todayDate,todayUnavailable,dailyUnavailable,published,metrics,empty,startDate,endDate,view}=await platform(w,'metrics')
      return clean({today,todayDate,todayUnavailable,dailyUnavailable,published,metrics,empty,startDate,endDate,view})
    }
    if(op==='releaseCheck') {
      requireOK(bound(w),'工程绑定已变更',409)
      const x=await readRelease(w.projectId,key=>platform(w,key,key==='project.status'?{runtime:true}:{}),{partial:true})
      requireOK(bound(w),'工程绑定已变更',409)
      return checkLocal(w,x,adapter.inspect(w),writable,null,owner)
    }
    const r=op==='submit'?await submitLocal(w,input,writable):await run(argumentsFor(w,op,input))
    const fresh=load(w.slug)
    requireOK(bound(fresh) && fresh.projectId===w.projectId,'工程绑定已变更，请在电脑核对',409)
    if(op==='share') {
      const file=r.privateOutput?.qrImagePath
      requireOK(file,'平台未返回线上分享码',502)
      return {image:png(inside(inside(root,w.projectDir+'/.dycard/preview'),file)),kind:r.privateOutput.kind}
    }
    const state=summary(fresh)
    if(op==='submit' && r.status==='awaiting_confirmation') {
      const release=fresh.release
      state.pending=true
      state.status='awaiting_confirmation'
      state.continuation=release.pending?.status==='awaiting_confirmation'&&release.pending.ref===r.ref?
        retainConfirmation('local',fresh.projectId,fresh,owner,release.pending.at,releaseState(fresh.projectId,{meta:release.meta,channel:release.channel}),r.userMessage?.confirmUrl):null
      state.message=state.continuation?'请本人点击继续在抖音确认，尚未送审。':'无法恢复官方确认页，请回查原任务，勿重复提交。'
    } else if(op==='submit') {
      state.pending=!!fresh.release.pending
      state.message='已发起提交。请刷新原记录核对审核状态，不要重复提交。'
    }
    else if(op==='gate' && !r.pass) state.message='未通过，请核对阻塞项。'
    else state.message='操作已完成，以下为工作流最新记录。'
    return state
  } finally {active.delete(w.slug)}
}
