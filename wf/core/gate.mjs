import { check, day, inside, move, now, relative, root, stage, workFile, text, write } from './state.mjs'
import { stageFile } from './next.mjs'
import { pathToFileURL } from 'node:url'
import { candidate, assertions } from '../tools/evidence.mjs'
import { findings, snapshot } from './remote.mjs'

export function green(w,key,id) {
  const gate=w.gates[key]
  return !!(gate?.pass && !gate.invalidatedAt && gate.candidate===id)
}
export function readiness(w,local) {
  const r=w.release, m=r.meta, c=r.channel, s=r.status
  const errors=[]
  if (!s || !local.bound || !r.commitId || !r.targetCodeVersion || r.stale || !s.loggedIn || !s.sandboxOnline || r.checkedOn!==day()) errors.push('候选或同步状态未核实')
  if (s && (s.changed.length || s.deleted.length || s.conflicts.length || s.pendingCommit)) errors.push('存在未同步、冲突或待提交文件')
  if (r.task || r.pending || r.inFlight) errors.push('存在原发布任务、确认或在审记录')
  if (!m || !m.title || m.title!==local.name || (!local.immersive && local.faceTitle!==m.title) || !/^.{4,10}$/u.test(m.title) || /未命名|模板|示例/.test(m.title)) errors.push('项目、卡面、发布三处名称不符或含占位')
  if (!m?.icon || !m.summary?.trim() || [...m.summary].length>120 || ![m.aliases,m.tags].every((a,i)=>a?.length>=1 && a.length<=5*(i+1) && a.every(v=>v.trim()))) errors.push('发布简介、转存图标或搜索词不完整')
  if (!m?.visibility || !m.workStatus || !m.association) errors.push('可见性或作品状态不明')
  if (m?.coverEditable===true ? !m.cover : m?.coverEditable!==false || m.workStatus!=='reusable') errors.push('封面缺失、锁状态不明或不可复用')
  if (!local.music || w.musicReview?.hash!==local.musicHash || !w.musicReview?.note) errors.push('核实本工程原创配乐、宿主配置与 DESIGN 一致并记录 music-review')
  if (!c || !Array.isArray(c.otherBlocks) || c.otherBlocks.length || (!c.needsPrecheck && !canSubmit(c))) errors.push(...(c?.otherBlocks?.length?c.otherBlocks:['发布检查不通过或通道未知']))
  return errors
}
export function canSubmit(c) {
  return c?.channel==='direct_cli' && c.canSubmit===true && c.canConfirm===false || c?.channel==='confirm_modal' && c.canConfirm===true && c.canSubmit===false
}
export function verifyBuild(ctx) {
  const {w,local,blocking,evidence,id}=ctx
  blocking.push(...local.hazards||[])
  const perf=inside(inside(root,w.projectDir),'performance-report.md')
  if(!/p95/i.test(text(perf)) || !/drawImage|绘制|次\/帧/i.test(text(perf))) blocking.push('缺 performance-report.md 或 P95、绘制基线')
  else evidence.push(relative(perf))
  const tests=assertions(w,id)
  if(!tests.passed) blocking.push(tests.files.length?'断言未全部通过，请查看测试证据':'缺 test/*.test.mjs')
  evidence.push(tests.ref)
  const v=w.verify
  if(!v?.passed || v.invalidatedAt || v.candidate!==id || ctx.i===4 && !v.full) blocking.push(`缺当前候选 verify${ctx.i===4?' --full':''} 成功回执`)
  else {
    evidence.push(v.ref)
    if(v.skipped?.length) blocking.push('平台存在跳过项，需核实：'+v.skipped.join('；'))
  }
  const s=w.release.status
  if(!s || s.changed.length || s.deleted.length || s.conflicts.length || s.pendingCommit) blocking.push('本地与候选版本未对齐')
}
export async function gate(w,i,api,{offline=false}={}) {
  check(i<=stage(w.stage),'不可跳过上游阶段')
  const key=`S${i}`, local=w.projectDir?api.inspect(w):{bound:false,issues:['未绑定工程']}
  const id=candidate(w,local)
  const blocking=[],evidence=[]
  if (i>0 && !local.bound) blocking.push(...local.issues)
  if (i>0 && (w.release.stale || !w.release.checkedAt || w.release.checkedOn!==day() || offline)) blocking.push('平台回执未刷新，不能判通过')
  const {run}=await import(pathToFileURL(stageFile(i,'gate.mjs')))
  const details=i && !local.bound ? {} : await run({w,i,api,local,id,blocking,evidence,verifyBuild,readiness,green})
  if ((i===3||i===4) && id!==candidate(w,api.inspect(w))) blocking.push('测试中工程内容发生变化，请重新验收')
  const result={stage:key,at:now(),candidate:id,fingerprint:snapshot(w.release),pass:!blocking.length,blocking:[...new Set(blocking)],evidence,...details}
  w.gates[key]=result
  const log=workFile(w,`evidence/gate-${key}-${result.at.replaceAll(':','')}.json`)
  write(log,result)
  result.ref=relative(log)
  if (result.pass && stage(w.stage)===i && i<8) move(w,i+1,`${key} 门禁通过`)
  return {...result,currentStage:w.stage,releaseIssues:findings(w.release)}
}
