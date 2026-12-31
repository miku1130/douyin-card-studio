import fs from 'node:fs'
import { base, command, inside, stage, stages, root, workFile, read, names, day } from './state.mjs'
import { route, runner } from './routes.mjs'
import { findings, snapshot } from './remote.mjs'

export const stageFile = (i,file) => inside(base,`stages/${stages[i].toLowerCase()}/${file}`)
export function next(w,opt={}) {
  const i=stage(w.stage), key=`S${i}`, r=w.release, g=w.gates[key]
  const assigned=route(w,i,opt)
  const needsTests=i===5 && (!w.gates.S4?.pass || w.gates.S4.invalidatedAt)
  const missing=needsTests && !w.gates.S4?.invalidatedAt ? w.gates.S4?.blocking : null
  const blocks=[...new Set([...findings(r),...(g?.invalidatedAt?[]:g?.blocking||[]),...(missing|| (needsTests?['待 S4 验收']:[]))])]
  let args=['run',key.toLowerCase(),w.slug], action=`执行${names[i]}`, required='readonly', owner=assigned.agent
  const valid=g?.pass && !g.invalidatedAt
  if (r.stale || (w.projectDir && r.checkedOn!==day())) {
    args=['refresh',w.slug]; action='重新核对平台状态'
  } else if (r.pending || r.inFlight || r.task) {
    args=['refresh',w.slug]; action='核对原任务，禁止重复提交'
    if (r.pending?.status==='awaiting_confirmation') action='平台待确认，尚未送审；请本人完成确认，再刷新原审核记录，勿重复提交'
  } else if (r.status?.conflicts?.length) {
    args=['status',w.slug]; action='核对双方修改并解决冲突'
  } else if (i===1 && !w.projectDir && w.creating) {
    args=['status',w.slug]; action='新建结果待核实，禁止重复创建'
  } else if (i===1 && !w.projectDir) {
    required=w.projectId?'pull':'create'; action=w.projectId?'拉取已绑定工程':'确认立项范围并创建空白工程'
    args=w.projectId?['pull',w.slug,'--project',w.projectId]:['create',w.slug]
  } else if (i===8) {
    const today=w.metrics.some(s=>s.date===day())
    args=[today?'report':'metrics',w.slug]; action=today?'观察运营数据，等待迭代决定':'采集今日运营数据'
  } else if (i===7) {
    args=['gate','s7',w.slug]; action='匹配本次审核结论'
  } else if (i===6 && (!w.gates.S5?.pass || w.gates.S5.invalidatedAt || w.gates.S5.fingerprint!==snapshot(r))) {
    action='候选或资料已变化，重新验收';args=['gate','s5',w.slug]
    if (w.gates.S5?.blocking?.length) { action='核对发布准备缺口';args=['run','s5',w.slug] }
  } else if (i===6) {
    const p=r.precheckReceipt, c=r.channel
    const ready=c && ((c.channel==='direct_cli' && c.canSubmit===true && c.canConfirm===false) || (c.channel==='confirm_modal' && c.canConfirm===true && c.canSubmit===false))
    const checked=Date.parse(p?.validUntil)>Date.now() && p.directEligible && p.scriptPassed && p.fingerprint===snapshot(r) && p.commitId===r.commitId && p.codeVersion===r.targetCodeVersion && ready && !c.blocking.length && c.precheck?.directEligible && c.precheck.commitId===r.commitId
    required=checked?'submit':'prepare'; args=[checked?'submit':'precheck',w.slug]; action=checked?'核对版本并提交一次':'运行预检；预检与审核期间不要删除原作品'
    if (p?.pendingCloudRules?.length || c?.precheck?.pendingCloudRules?.length) {required='readonly'; action='核实待检查云规则，停止提交';args=['report',w.slug]}
  } else if ((i===3 || i===4 || i===5) && (r.status?.changed.length || r.status?.deleted.length || r.status?.pendingCommit)) {
    action='同步本地改动并核对候选'; required='preview'; args=['push',w.slug,'--message','同步本地改动']
  } else if ((i===3 || i===4) && w.tests?.passed && !w.tests.invalidatedAt && (w.verify?.invalidatedAt || !w.verify?.passed || (i===4 && !w.verify?.full))) {
    action='平台完整校验'; required='preview'; args=['verify',w.slug,'--full']
  } else if (i===4 || needsTests) {
    action='检查断言、性能和浏览器验收缺口';args=['gate','s4',w.slug]
    if (missing?.length || i===4 && g?.blocking?.length) {
      action='补齐测试与目检证据';args=['run','s4',w.slug]
      if (w.tests?.passed && !w.tests.invalidatedAt && (!w.verify?.full || w.verify.invalidatedAt || !w.verify.passed || w.verify.candidate!==w.tests.candidate)) {
        action='平台完整校验';required='preview';args=['verify',w.slug,'--full']
      } else if (!w.tests?.passed) {action='核对失败断言';args=['run','s4',w.slug]}
    }
  } else if (valid || i===0 && fs.existsSync(workFile(w,'brief.json')) || i===1 && w.projectDir || i===5 && !g) {
    args=['gate',key.toLowerCase(),w.slug];action=`运行${names[i]}门禁`
  }
  const active=['run','gate'].includes(args[0])?stage(args[1]):needsTests && args[0]==='verify'?4:i
  const planned=route(w,active,opt)
  const overrides=[...(opt.agent?['--agent',opt.agent]:[]),...(opt.model?['--model',opt.model]:[])]
  if(args[0]==='run') args.push(...overrides)
  if(owner!=='human') owner=planned.agent
  const delegated=runner(planned,active)
  const available=delegated.available
  return {stage:w.stage, name:names[i], executor:planned,clientAvailable:available, owner,action,
    command:command(args),argv:[...args,'--json'],required,blocking:blocks,unverified:w.unverified,
    handoffCommand:command(['run',`s${active}`,w.slug,...overrides,'--export']),
    dispatchCommand:available && args[0]==='run' ? command([...args,'--dispatch']):null,
    // 默认用当前会话子智能体（对话可见、可并行）；--dispatch 的 CLI 进程只作后台备用。model 走该阶段分工的执行模型。
    delegate:available && args[0]==='run' ? {mode:'session',subagent:delegated.subagent,binary:delegated.binary,model:planned.model,command:command(['run',`s${active}`,w.slug,...overrides,'--dispatch']),exportCommand:command(['run',`s${active}`,w.slug,...overrides,'--export','--json'])}:null,
    prompt:command(['run',`s${active}`,w.slug,...overrides]),targetCodeVersion:r.targetCodeVersion||null,slug:w.slug,projectId:w.projectId}
}
export function pool(records) {
  const dir='prompts'
  const used=records.map(w=>read(workFile(w,'brief.json'))?.origin?.promptDoc || w.promptDoc)
  return fs.existsSync(inside(root,dir)) ? fs.readdirSync(inside(root,dir)).filter(f=>f.endsWith('.md') && !used.includes(`${dir}/${f}`)).sort().map(f=>`${dir}/${f}`) : []
}
export function origin(slug,title) {
  const offline=`games/${slug}.html`
  const doc=pool([]).find(d=>d.endsWith(`-${title}.md`))
  return {offline:fs.existsSync(inside(root,offline)) ? offline : null,promptDoc:doc||null}
}
