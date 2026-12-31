import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { check, devices, digest, inside, now, read, relative, root, workFile, write } from '../core/state.mjs'
import { clean } from '../core/receipt.mjs'
import { inspectFile } from './media.mjs'

const roles=['card','face','result','jump','landing','core','recovery']
export const fileHash=file=>digest(fs.readFileSync(file))
const source=w=>inside(root,w.projectDir)
const indexFile=w=>workFile(w,'evidence/index.json')
export const candidate=(w,local)=>digest(JSON.stringify([w.projectId,w.release.targetCodeVersion,w.release.commitId,local.fingerprint,w.round||0]))
export function assertions(w,id) {
  const dir=source(w), d=inside(dir,'test')
  const files=fs.existsSync(d)?fs.readdirSync(d,{recursive:true}).filter(f=>f.endsWith('.test.mjs')).map(f=>inside(d,f)):[]
  const result={at:now(),candidate:id,files:files.map(relative),passed:false,total:0}
  if (files.length) {
    const res=spawnSync(process.execPath,['--test','--test-reporter=tap',...files],{cwd:dir,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024})
    const out=res.stdout||''
    const counter=label=>Number(out.match(new RegExp(`^# ${label} (\\d+)`,'m'))?.[1] || 0)
    result.total=counter('tests')
    result.passed=res.status===0 && result.total>0 && counter('pass')===result.total && !counter('fail') && !counter('skipped') && !counter('todo')
    result.failed=out.split(/\r?\n/).filter(l=>/^\s*not ok/.test(l)).slice(0,20).map(clean)
    result.exitCode=res.status
  }
  const f=workFile(w,`evidence/tests-${result.at.replaceAll(':','')}.json`)
  result.ref=relative(f); write(f,result);w.tests=result
  return result
}
export function index(w,local,create=false) {
  const id=candidate(w,local), f=indexFile(w)
  let idx=read(f)
  if (idx?.candidate!==id) {
    if (idx && create) write(workFile(w,`evidence/index-${now().replaceAll(':','')}.json`),idx)
    idx={candidate:id,shots:[],checks:{controls:[],continuous:{},devices:Object.fromEntries(devices.map(d=>[d,{status:'未测',by:'创作者'}])),rounds:[]}}
    if(create) write(f,idx)
  }
  return idx
}
function files(w,local) {
  const dir=inside(source(w),local.browserDir)
  if(!fs.existsSync(dir)) return []
  return fs.readdirSync(dir,{recursive:true}).filter(n=>/\.(png|webp|jpe?g)$/i.test(n)).map(n=>inside(dir,n))
}
export function tool(w,cmd,opt,api) {
  check(w.projectDir,'请先绑定工程')
  const dir=source(w)
  if (cmd==='inspect') return inspectFile(inside(dir,opt.file),opt.role)
  const local=api.inspect(w), idx=index(w,local,true), shots=files(w,local)
  if (cmd==='review') {
    const file=inside(dir,opt.file)
    check(shots.includes(file) && roles.includes(opt.role),'只可目检本工程浏览器截图，角色为 '+roles.join('、'))
    check(!!opt.pass!==!!opt.fail && opt.note?.trim().length>=4 && clean(opt.note)===opt.note,'请用 --pass 或 --fail 记录实际目检结论和 --note 依据')
    const record={file:relative(file),sha256:fileHash(file),session:w.browser?.files?.includes(relative(file))?w.browser.session:null,at:now(),role:opt.role,note:opt.note,pass:!!opt.pass}
    idx.shots.push(record);write(indexFile(w),idx);return record
  }
  return {file:relative(indexFile(w)),...idx,files:shots.map(relative),tests:w.tests,verify:w.verify,unverified:w.unverified}
}
export function acceptance(w,local,blocking,evidence) {
  const idx=index(w,local,true), c=idx.checks||{}, shots=files(w,local), id=idx.candidate
  const verified=new Set(), latest=new Map()
  for(const s of idx.shots) if(s.session && s.session===w.browser?.session && w.browser.files.includes(s.file)) latest.set(s.file,s)
  const actual=shots.map(relative)
  for (const [file,s] of latest) {
    if (!actual.includes(file) || !s.pass || !s.note || s.sha256!==fileHash(inside(root,file)) || s.sha256!==w.browser.hashes?.[file]) blocking.push(`目检失败或已变更：${file}`)
    else {verified.add(s.role);evidence.push(file)}
  }
  for(const key of roles) if(!verified.has(key)) blocking.push(`缺目检：${key}`)
  evidence.push(relative(indexFile(w)))
  const browser=w.browser
  if (browser?.candidate!==id || !browser.closed || browser.errors!==0 || !browser.confirmed || !browser.jumped || !browser.openedLanding || browser.files.some(f=>!latest.get(f)?.pass)) blocking.push('缺本轮完整浏览器业务断言、全量目检、关闭或零错误回执')
  if (!(Number.isFinite(c.jumpMs) && c.jumpMs>0 && c.jumpMs<=3000 && ['cold','weak'].includes(c.condition) && c.continuity?.trim())) blocking.push('补测冷启动或弱网：实际入口跳转、3 秒内可操作及状态承接')
  if (!c.controls?.length || !c.controls.every(v=>v.name && v.expected && v.actual && v.pass===true)) blocking.push('缺逐控件点击与结果断言')
  const input=w.brief?.input
  if(!input) blocking.push('开题未确定持续输入类型')
  for(const name of ({drag:['连续拖动','反向'],press:['按住','慢揉','移出','松手'],multi:['多指']}[input]||[])) {
    if (!c.continuous?.[name]?.trim() || /未测|失败|未通过/.test(c.continuous[name])) blocking.push(`缺持续输入结论：${name}`)
  }
  const last=c.rounds?.at(-1)
  if (!last?.note || last.scores?.length!==7 || !last.scores.every(n=>Number.isInteger(n)&&n>=4&&n<=5) || c.rounds.length>3) blocking.push(c.rounds?.length>=3?'三轮审美未通过，交还作者':'缺七项审美评分或有低于 4 分项')
  w.unverified=devices.filter(d=>{
    const v=c.devices?.[d]
    return !(v?.status==='已测' && v.by && v.note)
  }).map(d=>`真机${d}`)
  if (!c.performance?.trim()) blocking.push('缺本轮同条件性能复测结论')
  const saved={candidate:id,at:now(),files:actual,reviewed:latest.size,verified:[...verified],checks:clean(c)}
  const f=workFile(w,`evidence/audit-${saved.at.replaceAll(':','')}.json`)
  write(f,saved);evidence.push(relative(f))
  write(workFile(w,'test-report.md'),[`# ${w.title} · ${w.release.targetCodeVersion||'候选待核实'} 验收`,
    `断言：${w.tests?.total||0} 项，${w.tests?.passed?'全绿':'未通过'}。截图 ${shots.length} 张，目检通过角色 ${[...verified].join('、')||'无'}。`,
    `平台完整校验：${w.verify?.candidate===id && w.verify.full && w.verify.passed?'已通过':'无有效通过回执'}。`,
    `阻塞：${blocking.join('；')||'无'}。`,`未验证：${w.unverified.join('、')||'无'}。`,`证据：${evidence.join('、')}。`].join('\n\n')+'\n')
  return {screenshots:shots.length,reviewed:verified.size,tests:w.tests.total,unverified:w.unverified}
}
