#!/usr/bin/env node
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { check, command, day, digest, init, inside, list, load, locked, move, read, relative, root, save, slugOf, stage, workFile, works, write } from './core/state.mjs'
import { configure, config, dispatch, route, routes } from './core/routes.mjs'
import { adapter, client } from './core/remote.mjs'
import { next, origin, pool } from './core/next.mjs'
import { clean } from './core/receipt.mjs'

const flags='json offline export dispatch parallel reset full runtime landing face pass fail'.split(' ')
const params='slug agent model stage note reason project caller caller-model name summary search-alias search-tag icon file role review expect target message task-id version-id visibility candidate session id prompt-doc count'.split(' ')
const options=Object.fromEntries([...flags,...params].map(k=>[k,{type:flags.includes(k)?'boolean':'string'}]))
const json=process.argv.includes('--json')
const clients=new Map()
async function service(name) {
  if (!clients.has(name)) clients.set(name,client(await adapter(name)))
  return clients.get(name)
}
function persist(w,type,msg,ref) {
  w.next=next(w)
  w.blocking=w.next.blocking
  save(w,type,msg,ref)
}
function rows(records) {
  return records.map(w=>({slug:w.slug,title:w.title,stage:w.stage,agent:route(w,stage(w.stage)).agent,
    version:w.release.targetCodeVersion || null,online:w.release.onlineVersion || null,
    review:w.release.stale?'未核实':w.release.pending?.status || w.release.submissions[0]?.status || (w.release.checkedAt?'未提交':'未核实'),
    cover:w.release.meta?.cover,design:w.local?.design,shots:w.local?.shots,blocking:next(w).blocking}))
}
async function calibrate(w,force=false) {
  if (w.projectDir && (force || w.release.stale || w.release.checkedOn!==day())) {
    try { await (await service(w.platform)).refresh(w) } finally { persist(w,'calibrate','校准平台事实') }
  }
}
async function allRecords(offline) {
  const records=list()
  if (!offline) for (const w of records) if (w.projectDir && w.release.checkedOn!==day()) {
    await locked(w.slug,async()=>{const current=load(w.slug); await calibrate(current).catch(()=>{}); Object.assign(w,current)})
  }
  return records
}
async function doctor(opt) {
  const platform=config().platform, svc=await service(platform)
  const queue=svc.api.discover(), records=[], errors=[]
  const worker=async()=>{
    while(queue.length) {
      const b=queue.shift()
      await locked(b.slug,async()=>{
        const exists=fs.existsSync(workFile(b,'state.json'))
        const w=exists ? load(b.slug) : Object.assign(init(b.slug,b.projectName,platform,3),b,origin(b.slug,b.projectName))
        const prior=read(workFile(w,'brief.json'))
        if(!exists && prior && fs.existsSync(workFile(w,'brief.md'))) w.brief={hash:digest(JSON.stringify(prior)),input:prior.input,source:'import'}
        const dir=inside(root,b.projectDir)
        const images=inside(dir,'.dycard/artifacts/browser')
        w.local={design:fs.existsSync(inside(dir,'DESIGN.md')),performance:fs.existsSync(inside(dir,'performance-report.md')),
          shots:fs.existsSync(images)?fs.readdirSync(images,{recursive:true}).filter(x=>/\.(png|webp|jpe?g)$/i.test(x)).length:0}
        if (w.projectId!==b.projectId || w.projectDir!==b.projectDir || w.platform!==platform) {
          w.release.stale='BINDING_MISMATCH'; errors.push({slug:w.slug,code:w.release.stale})
        } else if (!opt.offline) {
          try { await svc.refresh(w,{initial:!w.release.checkedAt,metrics:true}) }
          catch(e) { errors.push({slug:w.slug,code:e.code,message:e.message}) }
        }
        persist(w,'doctor','扫描本地工程与发布状态')
        records.push(w)
      })
    }
  }
  await Promise.all([worker(),worker()])
  if (errors.length) process.exitCode=1
  return {works:rows(records.sort((a,b)=>a.slug.localeCompare(b.slug))),pool:pool(list()),errors}
}
function focus(args) {
  if (args[0]) return slugOf(args[0])
  const last=read(inside(works,'.current.json'))?.slug
  if (last) return slugOf(last)
  const records=list()
  if (records.length===1) return records[0].slug
}
function report(w) {
  return {project:w.title,slug:w.slug,projectId:w.projectId,targetCodeVersion:w.release.targetCodeVersion,stage:w.stage,
    review:w.release.pending?.status || w.release.submissions[0]?.status || (w.release.checkedAt?'未提交':'未核实'),onlineVersion:w.release.onlineVersion,
    latestReceipt:w.lastReceipt,evidence:Object.values(w.gates).flatMap(g=>g.evidence||[]),unverified:w.unverified,next:next(w)}
}
async function main() {
  const {values:opt,positionals:[cmd,...args]}=parseArgs({options,allowPositionals:true})
  check(cmd==='reconcile-create' || opt.count===undefined,'--count 仅用于核实建卡额度拒绝')
  if (!cmd || cmd==='help') return {commands:[
    'doctor | list | board | status [slug] | use <slug> | next [slug] | report <slug> | evidence <slug>',
    'new "点子" [--slug x] [--prompt-doc 路径] | run <s0..s8> [slug] [--agent 名称] [--model 型号] [--export | --dispatch]',
    'run --dispatch [slug...] [--parallel] | 后台 CLI 子智能体（无人值守备用）；默认由当前会话子智能体执行 run 给出的提示词',
    'config [slug] [--stage s0] [--agent claude|gpt|其他名称] [--model 型号|default] [--reset]',
    'brief <slug> --file 开题.json | gate <s0..s8> [slug] | back <阶段> <slug> --reason 原因',
    'refresh | sync | metrics | logs | watch | verify --full | push --message 摘要 | precheck | submit | preview | share',
    'create | pull --project ID | attach | rename | meta | music-review --note 结论 | cover.inspect/anchor/guide/inspectCandidate/save | transfer',
    'reconcile-create <slug> --file 本作品末次额度拒绝回执相对路径 --count 已核实的平台项目总数（须超过原上限且确认无对应项目；只解除本地建卡锁）',
    'task.status | now/cancel --task-id ID | withdraw --version-id ID --reason 原因 | visibility --visibility public/private',
    'browser.open/shot/read/act/console/close | inspect --file 路径 | review --file 截图 --role 类型 --pass --note 结论',
    '各操作后接作品标识；--json 输出结构化数据；--offline 仅查看已有记录。']}
  if (cmd==='doctor') return doctor(opt)
  if (cmd==='config' && !args.length) return locked('config',()=>opt.agent||opt.model||opt.reset ? configure(null,opt) : routes())
  if (cmd==='new') {
    check(args.length===1 && args[0].trim() && args[0].length<500 && clean(args[0])===args[0],'请输入一句不含敏感信息的点子')
    const slug=slugOf(opt.slug||`idea-${randomUUID().slice(0,8)}`)
    return locked(slug,async()=>{
      const w=init(slug,args[0],config().platform), api=(await service(w.platform)).api
      check(!fs.existsSync(workFile(w,'state.json')) && !api.discover().some(b=>b.slug===slug),'作品已存在')
      Object.assign(w,origin(slug,w.title))
      if (opt['prompt-doc']) {
        check(pool([]).includes(opt['prompt-doc']),'请使用待开发池的文档路径')
        w.promptDoc=opt['prompt-doc']
      }
      if (opt.agent||opt.model) configure(w,{...opt,stage:opt.stage||'S0'})
      persist(w,'new','建立选题账本')
      write(inside(works,'.current.json'),{slug})
      return w.next
    })
  }
  const staged=['run','gate','back'].includes(cmd), i=staged?stage(args.shift()):null
  const slug=focus(args)
  if(!args.length) check(['list','board','status','next','refresh','sync','run','gate'].includes(cmd),'此动作须明确指定作品标识')
  if (cmd==='run' && opt.dispatch && opt.parallel) {
    check(!opt.export && !opt.offline,'并行委派不能与导出或离线同时使用')
    const slugs=[...new Set([slug,...args].filter(Boolean))].map(slugOf)
    check(slugs.length>1,'并行委派至少需要两个作品')
    const jobs=[], skipped=[]
    for(const s of slugs) {
      try {
        const result=await locked(s,()=>perform(load(s),cmd,i,opt))
        check(result.prompt,'无可用阶段提示词')
        jobs.push({slug:s,result})
      } catch(e) { skipped.push({slug:s,ok:false,error:clean(e.message)}) }
    }
    const settled=await Promise.allSettled(jobs.map(j=>dispatch(j.result.executor,j.result.prompt,i)))
    const results=[...skipped]
    for(const [n,j] of jobs.entries()) {
      const r=settled[n]
      if(r.status==='rejected') { results.push({slug:j.slug,ok:false,error:clean(r.reason?.message||'委派失败'),gate:command(['gate',`s${i}`,j.slug])}); continue }
      if(i===0) results.push(await locked(j.slug,async()=>{
        const {importBrief}=await import('./core/prompts.mjs')
        const w=load(j.slug)
        try {
          check(stage(w.stage)===0,'当前已离开开题阶段，停止自动导入')
          const brief=JSON.parse(r.value.replace(/^```(?:json)?\s*|\s*```$/g,''))
          const output=importBrief(w,brief,(await service(w.platform)).api,j.result.executor)
          persist(w,'brief','接收开题结果',output.file)
          return {slug:j.slug,ok:true,...output}
        } catch(e) { return {slug:j.slug,ok:false,error:clean(e.message),reply:clean(r.value)} }
      }))
      else results.push({slug:j.slug,ok:true,executor:j.result.executor,reply:clean(r.value),gate:command(['gate',`s${i}`,j.slug])})
    }
    return {parallel:true,stage:`S${i}`,results}
  }
  check(args.length<=1,'仅可指定一个作品')
  if (['board','list'].includes(cmd) || !slug && ['status','next','sync','refresh'].includes(cmd)) {
    if(['sync','refresh'].includes(cmd)) {
      check(!opt.offline,'刷新需要联网')
      const summary=[]
      for(const record of list().filter(v=>v.projectDir)) await locked(record.slug,async()=>{
        const w=load(record.slug)
        try { await calibrate(w,true) } catch {process.exitCode=1}
        summary.push(w)
      })
      return rows(summary)
    }
    const records=await allRecords(opt.offline)
    if (cmd==='board') return (await import('./board/index.mjs')).board(records,pool(records))
    if (cmd==='next') return records.length?records.map(w=>next(w,opt)):{command:command(['doctor']),owner:route(null,0,opt).agent}
    return rows(records)
  }
  check(slug,'请指定作品，或先用 use 选择当前作品')
  check(!(opt.offline && ['sync','refresh'].includes(cmd)),'刷新需要联网')
  if (cmd==='run' && opt.dispatch) {
    check(!opt.export,'导出与执行请选择其一')
    const result=await locked(slug,()=>perform(load(slug),cmd,i,opt))
    const reply=await dispatch(result.executor,result.prompt,i)
    if (i===0) return locked(slug,async()=>{
      const {importBrief}=await import('./core/prompts.mjs')
      const w=load(slug)
      check(stage(w.stage)===0,'当前已离开开题阶段，停止自动导入')
      let brief
      try { brief=JSON.parse(reply.replace(/^```(?:json)?\s*|\s*```$/g,'')) } catch { return {ok:false,message:'开题返回待澄清或格式不正确，未导入',reply:clean(reply)} }
      const output=importBrief(w,brief,(await service(w.platform)).api,result.executor)
      persist(w,'brief','接收开题结果',output.file)
      return output
    })
    return {executor:result.executor,reply:clean(reply),gate:command(['gate',`s${i}`,slug])}
  }
  return locked(slug,()=>perform(load(slug),cmd,i,opt))
}
async function perform(w,cmd,i,opt) {
  if(cmd==='use') {write(inside(works,'.current.json'),{slug:w.slug});return next(w)}
  if(cmd==='config') {
    if(!opt.reset && !opt.agent && !opt.model) return routes(w)
    const settings=configure(w,opt);persist(w,cmd,'设置执行分工');return settings
  }
  const svc=await service(w.platform)
  if (['status','next','report','run','gate','refresh','sync'].includes(cmd) && !opt.offline) await calibrate(w,['refresh','sync'].includes(cmd))
  if (cmd==='next') return next(w,opt)
  if (cmd==='report') return report(w)
  if (['status','sync','refresh'].includes(cmd)) return {...w,blocking:next(w).blocking,next:next(w)}
  if (cmd==='run') {
    if(opt.dispatch) {
      check(i===stage(w.stage) || (next(w).argv[0]==='run' && next(w).argv[1]===`s${i}`),'只能委派当前阶段或明确要求补验的阶段')
      check(!opt.offline && !w.release.pending && !w.release.inFlight && !w.release.task && !w.release.stale,'先核实原任务和平台状态')
    }
    const {prompt}=await import('./core/prompts.mjs')
    const output=prompt(w,i,opt,svc.api)
    if(opt.export) {
      const file=workFile(w,`handoff/s${i}.md`)
      write(file,output.prompt);persist(w,cmd,'导出阶段提示词',relative(file));return {file:relative(file),executor:output.executor}
    }
    return output
  }
  check(!opt.offline || ['evidence','inspect','brief','gate'].includes(cmd),'平台操作必须在线')
  let result
  try {
    if (cmd==='brief') {
      const {importBrief}=await import('./core/prompts.mjs')
      result=importBrief(w,read(inside(root,opt.file)),svc.api,route(w,0,opt))
    } else if (cmd==='back') {
      check(i<stage(w.stage) && opt.reason?.trim() && !w.release.pending && !w.release.inFlight && !w.release.task,'需要明确的回退阶段、原因且无待处理任务')
      move(w,i,clean(opt.reason));result=next(w)
    } else if (cmd==='gate') {
      const {gate}=await import('./core/gate.mjs')
      result=await gate(w,i,svc.api,{offline:opt.offline})
      if (!result.pass) process.exitCode=2
    } else if (['evidence','inspect','review'].includes(cmd)) {
      result=(await import('./tools/evidence.mjs')).tool(w,cmd,opt,svc.api)
    } else {
      result=await (await import('./core/actions.mjs')).performAction(w,cmd,opt,svc)
    }
    persist(w,cmd,cmd==='reconcile-create' ? result.action : `${cmd} 已记录`,result?.ref || result?.file)
    return result
  } catch(e) {
    persist(w,'error',`${cmd}：${clean(e.code||'未完成')}`)
    throw e
  }
}
function show(result) {
  if(json) return console.log(JSON.stringify(result,null,2))
  if(result?.prompt && result.executor && !result.command) return console.log(result.prompt)
  if(result?.commands) return console.log(result.commands.join('\n'))
  if(Array.isArray(result) || result?.works) {
    console.table((result.works||result).map(r=>r.command?{作品:r.slug,阶段:r.stage,执行:r.owner,下一步:r.command}:{作品:r.title,标识:r.slug,阶段:r.stage,执行:r.agent,候选:r.version,最近上线:r.online,审核:r.review,截图:r.shots,缺口:r.blocking.join('；')}))
    if(result.errors?.length) console.table(result.errors)
    if(result.pool) console.log(`待开发 ${result.pool.length} 项`)
  } else if(result?.command) console.log(`${result.slug||''} ${result.stage||''} ${result.owner}：${result.action||''}\n${result.blocking?.join('；')||''}\n${result.command}`)
  else console.log(JSON.stringify(result,null,2))
}
main().then(show).catch(e=>{
  const error={code:e.code||'WORKFLOW_ERROR',message:clean(e.message)}
  if (json) console.log(JSON.stringify({ok:false,error}))
  else console.error(`${error.code}：${error.message}`)
  process.exitCode=1
})
