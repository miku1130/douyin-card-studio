import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { check, digest, inside, list, locked, now, read, relative, root, save, stage, text, workFile, works, write } from './state.mjs'
import { green, readiness, canSubmit } from './gate.mjs'
import { snapshot } from './remote.mjs'
import { clean } from './receipt.mjs'
import { candidate,fileHash } from '../tools/evidence.mjs'
import { inventory } from '../tools/media.mjs'

const aliases={push:'sync.push',create:'project.createBlank',pull:'project.pull',attach:'project.attach',rename:'project.rename',watch:'review.watch',
  meta:'meta.write',visibility:'meta.write',withdraw:'review.withdraw',cancel:'task.cancel',now:'task.now',transfer:'assets.transfer'}
const readonly=new Set(['metrics','logs','watch','task.status','domain.list','privacy.get','cloud.status','attach','music-review'])
const commands=new Set([...readonly,
  'push','verify','preview','browser.open','browser.shot','browser.read','browser.act','browser.console','browser.close','transfer',
  'meta','rename','cover.inspect','cover.anchor','cover.guide','cover.inspectCandidate','cover.save','precheck',
  'submit','share','withdraw','now','cancel','visibility','create','pull','deps.three'])

export function ensureRelease(w,local,submit=false) {
  const r=w.release, id=candidate(w,local), fp=snapshot(r)
  check(stage(w.stage)===6 && green(w,'S4',id) && green(w,'S5',id) && w.gates.S5.fingerprint===fp,'S4/S5 快照与当前版本或资料不符，请复验','DRIFT')
  const issues=readiness(w,local)
  check(!issues.length,issues.join('；'),'BLOCKED')
  if (!submit) return
  const p=r.precheckReceipt,c=r.channel
  check(p?.scriptPassed===true && p.directEligible===true && p.fingerprint===fp && p.commitId===r.commitId && p.codeVersion===r.targetCodeVersion && Date.parse(p.validUntil)>Date.now(),'预检无效、已过期或绑定不匹配','PRECHECK_REQUIRED')
  check(!p.pendingCloudRules.length && !c.precheck.pendingCloudRules.length && c.precheck.directEligible===true && c.precheck.commitId===r.commitId,'云规则或资格待核实','PENDING_CLOUD')
  check(!c.blocking.length && canSubmit(c),'提交通道未就绪或字段矛盾','CHANNEL_BLOCKED')
}
async function release(w,svc,cmd,local) {
  const r=w.release, fp=snapshot(r)
  ensureRelease(w,local,cmd==='submit')
  if (cmd==='precheck') {
    console.error('预检和审核期间不要删除原作品。')
    delete r.precheckReceipt
    const result=await svc.call(w,'precheck')
    const p=result.data.precheck
    check((p.commitId||result.data.commitId)===r.commitId && (!p.codeVersion || p.codeVersion===r.targetCodeVersion),'预检候选变化，请回 S5','DRIFT')
    r.precheckReceipt={...p,commitId:r.commitId,codeVersion:r.targetCodeVersion,ref:result.ref,fingerprint:fp,at:p.at||result.at}
    await svc.refresh(w,{runtime:true})
    check(fp===snapshot(w.release) && w.release.precheckReceipt,'预检后发生漂移，请回 S5','DRIFT')
    check(!p.pendingCloudRules.length,'云规则尚未核实，停止提交','PENDING_CLOUD')
    ensureRelease(w,svc.api.inspect(w),true)
    return {ref:result.ref,precheck:w.release.precheckReceipt,channel:w.release.channel.channel}
  }
  // 工作台在工作流锁内、最后一次刷新后复核用户所见快照。
  svc.beforeSubmit?.(w,local)
  // 在发请求前先持久化提交目标，即使进程中断也不能盲重发。
  r.pending={status:'unknown',at:now(),targetCodeVersion:r.targetCodeVersion,commitId:r.commitId,before:r.submissions.map(v=>v.versionId)}
  save(w,'submit.started','已锁定提交，结果待核实')
  let result
  try {
    result=await svc.call(w,'submit',{version:r.targetCodeVersion})
    const d=result.data
    check((!d.codeVersion || d.codeVersion===r.targetCodeVersion) && (!d.commitId || d.commitId===r.commitId),'提交目标不一致，查原任务','DRIFT')
    r.pending.ref=result.ref
    r.pending.status=d.status==='awaiting_confirmation' ? d.status : 'submitted_pending_review'
    save(w,'submit.received',r.pending.status,result.ref)
    if (r.pending.status==='awaiting_confirmation') {
      // 私有输出仅交给工作台的安全打开动作，独立命令只报告人工交接。
      const handoff={status:r.pending.status,ref:result.ref,message:'请本人在抖音创作者中心确认原作品，再刷新审核记录，勿重复提交。'}
      if(svc.beforeSubmit)Object.defineProperty(handoff,'userMessage',{value:result.privateOutput})
      return handoff
    }
  } finally {
    if (r.pending?.status!=='awaiting_confirmation') await svc.refresh(w).catch(()=>{})
  }
  return {status:w.release.pending?.status||'已查到送审记录',ref:result.ref,stage:w.stage}
}
async function bind(w,cmd,opt,svc) {
  check(stage(w.stage)===1 && w.gates.S0?.pass && !w.gates.S0.invalidatedAt && !w.projectDir,'请先完成准入，已有绑定不能覆盖')
  const {api}=svc
  if (cmd!=='attach') {
    check(!api.discover().some(x=>x.slug===w.slug),'目标目录已有工程')
    if (cmd==='create') {
      check(!w.projectId && !w.creating,'已经创建或创建结果不明，请先查证')
      w.creating=true;save(w,'create','已请求立项')
      const created=await svc.call(w,'project.createBlank',opt)
      check(created.data.projectId,'未返回明确的项目 ID')
      w.projectId=created.data.projectId;w.creating=false
      return created
    }
    check(opt.project && (!w.projectId || opt.project===w.projectId) && !api.discover().some(x=>x.projectId===opt.project),'请核对项目 ID 或已有绑定')
    save(w,'pull','已请求拉取')
    await svc.call(w,'project.pull',opt)
  }
  const b=(await svc.call(w,'project.attach')).data
  check(b?.projectId && (!w.projectId || w.projectId===b.projectId) && (!opt.project || b.projectId===opt.project) && !list().some(v=>v.slug!==w.slug && v.projectId===b.projectId),'项目未找到、绑定重复或 ID 不符')
  Object.assign(w,b)
  await svc.refresh(w)
  return b
}
async function transfer(w,svc) {
  const {issues,assets}=inventory(w,svc.api,true)
  check(!issues.length,issues.join('；'))
  const file=workFile(w,'assets.json')
  const uploaded=[]
  await locked('transfer',async()=>{
    const stamp=inside(works,'.last-transfer.json')
    for(const a of assets.filter(item=>!item.url)) {
      const wait=1250-(Date.now()-read(stamp,0))
      if(wait>0) await delay(wait)
      const source=inside(inside(root,w.projectDir),a.file)
      check(fileHash(source)===a.sourceSha256,'素材源已变更')
      const action=a.role==='banner'?'assets.buildBackground':'assets.transfer'
      let result
      try {result=await svc.call(w,action,{file:source,sourceSha256:a.sourceSha256})} finally {write(stamp,Date.now())}
      check(svc.api.material(result.privateOutput?.url),'未获得有效转存地址，暂停队列')
      a.url=result.privateOutput.url;a.ref=result.ref;a.baseColor=result.privateOutput.baseColor
      uploaded.push(a.id);write(file,assets)
    }
  })
  return {uploaded,file:relative(file)}
}
async function browser(w,cmd,opt,svc,id) {
  const dir=inside(root,w.projectDir)
  let b=w.browser
  if(cmd==='browser.open' && (!b || b.closed)) {
    b=w.browser={session:`wf-${w.slug}-${randomUUID().slice(0,8)}`,candidate:id,files:[],refs:[],hashes:{},closed:false}
  }
  check(b && !b.closed && (cmd==='browser.close' || b.candidate===id),'请先打开本版本独立浏览器会话，旧会话先 close')
  if (opt.name) check(/^[a-z0-9_-]+$/i.test(opt.name),'截图名不合法')
  if (cmd==='browser.open' || cmd==='browser.act') delete b.errors
  if (cmd==='browser.act') b.confirmed=false
  const receipt=await svc.call(w,cmd,{...opt,session:b.session})
  b.refs.push(receipt.ref)
  if(cmd==='browser.open' && opt.landing) b.openedLanding=true
  if(cmd==='browser.close') b.closed=true
  else if(cmd==='browser.console') b.errors=receipt.data.errors
  else if(cmd==='browser.act') {
    b.confirmed=receipt.data.confirmed
    if(b.confirmed && !b.openedLanding && opt.name==='jump') b.jumped=true
    check(b.confirmed,'点击结果未确认，请复核业务状态')
  }
  for(const file of receipt.data.artifacts||[]) {
    const f=inside(dir,file)
    if (/\.(png|jpe?g|webp)$/i.test(f)) {
      b.files.push(relative(f)); b.hashes[relative(f)]=fileHash(f)
    }
    if(cmd==='browser.console' && /\.json$/i.test(f)) {
      const d=read(f)
      if (d?.ok && Array.isArray(d.logs) && !d.logsTruncated && !d.collector?.dropped) b.errors=d.logs.length
    }
  }
  return {session:b.session,ref:receipt.ref,...receipt.data,errors:b.errors}
}
function reconcileCreate(w,opt,api) {
  const {lastReceipt:last,release:r}=w
  check(w.platform==='douyin-card' && stage(w.stage)===1 && w.gates.S0?.pass===true && !w.gates.S0.invalidatedAt && w.creating===true,'仅核实准入有效且仍锁定的 S1 建卡请求')
  check(Object.keys(opt).every(k=>['file','count','json'].includes(k)),'核实建卡只接受 --file、--count 和 --json')
  check(w.projectId===null && w.projectDir===null && !w.conversationId && !w.resume && !w.resumeId &&
    !r.status && !r.pending && !r.inFlight && !r.task && !r.stale && !r.submissions.length &&
    !api.discover().some(x=>x.slug===w.slug),'存在绑定或原任务，保留创建锁')
  check(last?.action==='project.createBlank' && last.ok===false && Object.keys(last).every(k=>['at','action','ok','ref'].includes(k)) &&
    typeof last.ref==='string' && opt.file===last.ref && last.ref.startsWith(`works/${w.slug}/receipts/`),'请指定本作品最新建卡失败回执')
  const file=inside(workFile(w,'receipts'),inside(root,last.ref))
  check(relative(file)===last.ref && file.endsWith('.json'),'请使用原始回执相对路径')
  const receipt=read(file), error=receipt?.error
  check(receipt?.at===last.at && receipt.action===last.action && receipt.ok===false && error?.code==='CARD_CREATE_NOT_ALLOWED','没有可确认的额度拒绝，保留创建锁')
  // 只认适配器归档的明确拒绝；额外的结果、ID 或继续创建提示都不能据此重试。
  check(Object.keys(receipt).every(k=>['at','action','ok','error'].includes(k)) && Object.keys(error).every(k=>['code','message','hint'].includes(k)) &&
    typeof error.message==='string' && (error.hint==null || typeof error.hint==='string') && !/resume|card_\d+|(?:project|conversation)[ _-]?id|项目\s*ID|空项目|已创建|已新建|继续创建|恢复创建/i.test(error.message+' '+(error.hint||'')),'建卡结果可能已有项目或可恢复，保留创建锁')
  // 提额提示可能还包含未来额度，只取“已达上限”后的原值。
  const limit=Number(/^项目数已达上限\s*[（(]\s*([1-9]\d*)\s*个\s*[）)]/.exec(error.message)?.[1]), count=Number(opt.count)
  check(Number.isSafeInteger(limit) && Number.isSafeInteger(count) && String(count)===opt.count && count>limit,'须以 --count 提供已核实且超过原上限的平台项目总数')

  // 请求落盘后若进程中断，lastReceipt 可能仍指向上一次。只允许本次请求附带一次 CLI 版本检查。
  let events
  try { events=text(workFile(w,'events.jsonl')).trim().split(/\r?\n/).map(line=>JSON.parse(line)) }
  catch { throw new Error('无法核对建卡事件，保留创建锁') }
  const start=events.findLastIndex(e=>['create','pull','attach','transition','reconcile-create'].includes(e.type))
  const request=events[start], receipts=events.slice(start+1).filter(e=>e.type==='receipt'), latest=receipts.at(-1)
  check(request?.type==='create' && request.summary==='已请求立项' && request.stage===w.stage && !request.ref &&
    (receipts.length===1 || receipts.length===2 && receipts[0].summary==='upgradeCheck：成功') &&
    latest.ref===last.ref && latest.stage===w.stage && latest.summary===`${last.action}：${error.code}` &&
    Date.parse(w.stageEnteredAt)<=Date.parse(request.ts) && Date.parse(request.ts)<=Date.parse(last.at) && Date.parse(last.at)<=Date.parse(latest.ts),'拒绝回执与本轮末次建卡请求不符，保留创建锁')
  w.creating=false
  return {ref:last.ref,limit,count,action:`已核实建卡额度拒绝：原上限 ${limit}，核对项目数 ${count}，已解除本地建卡锁`}
}
export async function performAction(w,cmd,opt,svc) {
  if (cmd==='reconcile-create') return reconcileCreate(w,opt,svc.api)
  check(commands.has(cmd),`不支持的命令 ${cmd}，运行 help 查询`)
  const target=({pull:opt.project,withdraw:opt['version-id'],cancel:opt['task-id'],now:opt['task-id'],visibility:opt.visibility})[cmd]
  opt.callerModel=opt['caller-model']
  if (['create','attach','pull'].includes(cmd)) return bind(w,cmd,opt,svc)
  check(w.projectDir && svc.api.inspect(w).bound,'工程绑定不明确')
  if (cmd==='metrics') return svc.recordMetrics(w)
  if (cmd==='music-review') {
    const local=svc.api.inspect(w)
    check(local.music && opt.note?.trim().length>=5 && clean(opt.note)===opt.note,'核对原创来源、配置和 DESIGN 后提供 --note 结论')
    return w.musicReview={at:now(),hash:local.musicHash,note:opt.note}
  }
  if (readonly.has(cmd)) {
    const result=await svc.call(w,aliases[cmd]||cmd,opt)
    if(cmd==='watch') await svc.refresh(w)
    return result
  }
  const before=snapshot(w.release)
  if(cmd!=='browser.close') await svc.refresh(w,{runtime:['precheck','submit'].includes(cmd)})
  const r=w.release, s=r.status, local=svc.api.inspect(w), id=candidate(w,local)
  const dir=inside(root,w.projectDir)
  if (cmd==='browser.close') return browser(w,cmd,opt,svc,id)
  check(s?.loggedIn && local.bound && !s.conflicts.length && !r.pending,'登录、绑定、冲突或提交结果待核实')
  if(!['withdraw','now','cancel','share'].includes(cmd)) check(!r.task && !r.inFlight && r.meta.workStatus!=='non_compliant','平台不可写，先查原任务或不合规原因')
  if (cmd==='precheck'||cmd==='submit') return release(w,svc,cmd,local)
  if (cmd==='transfer') return transfer(w,svc)
  if (cmd==='deps.three') {
    check([2,3].includes(stage(w.stage)) && ['landing','opencard'].includes(opt.target),'仅制作期可安装三维运行库，请指定 --target landing 或 opencard')
    check(!s.pendingCommit && !s.changed.length && !s.deleted.length,'先核对工程内未同步的文件')
    const manifest=inside(dir,opt.target==='opencard'?'opencard/package.json':'package.json')
    check(!read(manifest).dependencies?.['@open-dy/threejs'],'已声明三维依赖，请核对现有版本')
    const result=await svc.call(w,cmd,opt)
    await svc.refresh(w)
    check(read(manifest).dependencies?.['@open-dy/threejs'] && !w.release.status.conflicts.length,'依赖回读未确认，请核对原安装状态')
    return result
  }
  if (cmd==='push') {
    check(opt.message && [...opt.message].length<=16 && /[\u4e00-\u9fff]/.test(opt.message) && clean(opt.message)===opt.message,'需要 16 字内的中文摘要')
    check(s.changed.length || s.deleted.length || s.pendingCommit,'无待同步修改')
    check(before===snapshot(r),'待同步范围已变化，请先复核','DRIFT')
  }
  if (['verify','preview'].includes(cmd)||cmd.startsWith('browser.')) check(!s.pendingCommit && !s.changed.length && !s.deleted.length,'先核实并同步本地改动')
  if (cmd.startsWith('browser.')) return browser(w,cmd,opt,svc,id)
  if (cmd.startsWith('cover.')) {
    check(r.coverEditable===true && ['first_publish','deleted','recreate','deleted_recreate'].includes(r.meta.workStatus),'封面锁定或状态不明，沿用已有封面')
    if(['cover.guide','cover.inspectCandidate'].includes(cmd)) opt.file=inside(dir,opt.file)
    if(cmd==='cover.save') {
      opt.candidate=inside(dir,opt.candidate)
      check(opt.review?.trim().length>=6 && w.coverGrid?.id===id && fileHash(inside(dir,w.coverGrid.path))===w.coverGrid.hash && opt.candidate===w.coverGrid.candidate && fileHash(opt.candidate)===w.coverGrid.candidateHash,'先检查同一候选的网格并提供目检结论')
    }
  }
  if (cmd==='visibility') {
    check(['private','public'].includes(target),'可见性只能为 private 或 public')
    opt={visibility:target}
  }
  if (cmd==='meta' || cmd==='rename') {
    const fields=['name','summary','icon','search-alias','search-tag']
    check(!opt.visibility && fields.some(k=>opt[k]) && fields.every(k=>!opt[k] || k==='icon' || clean(opt[k])===opt[k]),'只允许明确指定的资料字段，可见性用 visibility 命令')
    if(opt.icon) check(svc.api.material(opt.icon) && read(workFile(w,'assets.json'),[]).some(a=>a.role==='icon' && a.url===opt.icon && a.review),'需使用本工程已验收转存的图标')
    if(opt.name) check([...opt.name].length<=20,'名称超过 20 字')
    if(opt.summary) check([...opt.summary].length<=120,'简介超过 120 字')
    for(const k of ['search-alias','search-tag']) if(opt[k]) check(opt[k].split(/[,，]/).length<=(k==='search-alias'?5:10) && opt[k].split(/[,，]/).every(v=>v.trim()),'搜索词数量或格式不符')
  }
  if (cmd==='withdraw') check(r.inFlight && r.submissions.some(v=>v.versionId===target && ['saving','auditing'].includes(v.status)) && opt.reason?.trim(),'目标不在审或缺撤回原因')
  if (['now','cancel'].includes(cmd)) check(r.task?.taskId && r.task.taskId===target,'定时任务不匹配')
  if(cmd==='verify') {
    delete w.verify
    for(const key of ['S3','S4','S5']) if(w.gates[key]) w.gates[key].invalidatedAt=now()
  }
  const result=await svc.call(w,aliases[cmd]||cmd,opt)
  if(cmd==='verify') {
    w.verify={...result.data,candidate:id,ref:result.ref,at:result.at}
    check(w.verify.passed && (!opt.full||w.verify.full),'校验未完整通过，请查 logs')
  }
  if(cmd==='cover.inspectCandidate') {
    const grid=inside(dir,result.data.inspectImagePath)
    // cover.save 读取候选清单并校验其中的 PNG 摘要，不能直接传预览图。
    const candidateFile=inside(dir,result.data.candidateJsonPath||result.data.candidatePath||grid.replace(/_grid\.png$/,'.json'))
    w.coverGrid={id,path:grid,hash:fileHash(grid),candidate:candidateFile,candidateHash:fileHash(candidateFile)}
  }
  if (['push','rename','meta','visibility','withdraw','now','cancel','cover.save'].includes(cmd)) {
    await svc.refresh(w)
    const {status,meta}=w.release
    if(cmd==='push') check(!result.data.commitError && result.data.committed!==false && !status.pendingCommit && !status.conflicts.length && !status.changed.length && !status.deleted.length,'同步后仍有冲突、修改或未提交版本')
    if(cmd==='rename') check(svc.api.inspect(w).name===opt.name,'项目名回读不一致')
    if(cmd==='meta'||cmd==='visibility') {
      const got={name:meta.title,summary:meta.summary,visibility:meta.visibility,'search-alias':meta.aliases.join(','),'search-tag':meta.tags.join(',')}
      for(const [k,v] of Object.entries(got)) if(opt[k]) check(v===(k.startsWith('search-')?opt[k].replaceAll('，',','):opt[k]),`资料回读不一致：${k}`)
      if(opt.icon) check(meta.iconHash===digest(opt.icon),'图标回读不一致')
    }
    if(cmd==='cover.save') check(meta.cover,'平台未确认封面')
  }
  return result
}
