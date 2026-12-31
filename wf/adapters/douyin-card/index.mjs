import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { check, digest, inside, read, relative, root, slugOf, text } from '../../core/state.mjs'
import { clean } from '../../core/receipt.mjs'
import { normalize } from './normalize.mjs'

const exec = promisify(execFile)
const folder = inside(root,'douyin')
const skills = ['generate','design','capability','browser','game-perf','game-remix','optimize','llm']
export const material = url => {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && /^lf-aihub\.douyin(pic|vod)\.com$/.test(u.host)
  } catch { return false }
}
export function binding(slug) {
  const dir = inside(folder, slugOf(slug))
  const p = read(inside(dir,'.dycard/project.json'))
  if (!p) return null
  check(/^card_\d+_ext$/.test(p.projectId), `项目绑定无效：${slug}`)
  return {slug, projectId:p.projectId, projectDir:relative(dir), conversationId:p.conversationId, projectName:p.projectName}
}
export function discover() {
  if (!fs.existsSync(folder)) return []
  return fs.readdirSync(folder,{withFileTypes:true}).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => binding(d.name)).filter(Boolean)
}
export function inspect(w) {
  const b = binding(w.slug)
  if (!b) return {bound:false, skills:[], issues:['缺少工程绑定']}
  const dir = inside(root,b.projectDir)
  const feed = read(inside(dir,'feed/feed-card.json'),{})
  const bgm = feed.BgmConfig
  const present = skills.filter(s => fs.existsSync(inside(dir,`.agents/skills/douyin-interest-card-${s}/SKILL.md`)))
  const issues = []
  if (b.projectId !== w.projectId || b.projectDir !== w.projectDir || b.conversationId !== w.conversationId) issues.push('工程身份已改变')
  if (discover().filter(p => p.projectId === b.projectId).length !== 1) issues.push('存在重复工程绑定')
  const source = ['opencard/src', 'opencard/card-data','src'].flatMap(sub => {
    const d = inside(dir,sub)
    return !fs.existsSync(d) ? [] : fs.readdirSync(d,{recursive:true}).filter(f => /\.(?:[jt]sx?|css|json)$/.test(f)).map(f => {
      const file = inside(d,f)
      return {file:relative(file),card:sub.startsWith('opencard'),code:text(file)}
    })
  })
  const hazards = []
  let entries = 0
  for (const {file,card,code} of source) {
    if (card) {
      entries += (code.match(/\bnavigateToMiniProgram\s*\(/g) || []).length
      if (/\b(?:on(?:Touch(?:Move|Start|End)|Pointer\w*|Long(?:Press|Tap)|Pan\w*)|Swiper|Slider)\b/i.test(code)) hazards.push(`卡面连续手势：${file}`)
    }
    if (/<(?:iframe|WebView)\b|data:(?:image|audio|video|font)\/|\bsrc\s*=\s*['"](?:\.\/|\/)/i.test(code)) hazards.push(`嵌入或素材地址：${file}`)
    if ((code.match(/https?:\/\/[^\s'"`<>)}]+/g)||[]).some(url => !material(url) && !/^https:\/\/www\.iesdouyin\.com\//.test(url))) hazards.push(`外站或临时地址：${file}`)
  }
  if (entries !== 1 || !source.some(s => s.card && !s.file.endsWith('app.config.ts') && s.code.includes('pages/index/index'))) hazards.push('核实唯一落地页入口和路由')
  if (!source.some(s => !s.card && /\/src\/pages\/index\/index\.[jt]sx?$/.test(s.file))) hazards.push('落地页源码缺失')
  return {bound:issues.length===0, issues, name:b.projectName, skills:present, skillsReady:present.length===skills.length,
    immersive:feed.CardRenderMode===1 && read(inside(dir,'config/card-routing.json'),{})?.cardType==='post',
    faceTitle:(feed.RecommendReasonPrefix||'')+(feed.RecommendReasonSuffix||''), hazards,
    music:material(feed.BgMusicUrl) && typeof bgm?.auto_play === 'boolean' && ['pause','stop','continue','duck'].includes(bgm.landing_behavior) && Number.isFinite(bgm.bgm_ducking_volume) && bgm.bgm_ducking_volume>=0 && bgm.bgm_ducking_volume<=1,
    musicHash:digest(JSON.stringify([feed.BgMusicUrl,bgm])), browserDir:'.dycard/artifacts/browser',
    fingerprint:digest(JSON.stringify([source,feed,text(inside(dir,'config/card-routing.json')),text(inside(dir,'package.json'))]))}
}
const restricted = {
  '金融':/理财|贷款|投资|股票|保险|数字货币|借贷|基金|信用卡/, '公益':/募捐|公益|慈善|捐赠|志愿招募/,
  '医疗':/医疗|问诊|诊断|用药|医美|治疗|体检/, '号卡':/号卡|流量卡|电话卡|宽带|SIM卡/i, '教育K12':/学科辅导|提分|招生|K12|中小学|学龄前/i,
  '社交/UGC':/陌生人|交友|匹配聊天|相亲|婚恋|聊天陪伴|论坛|UGC|(?:上传|输入|自定义|创作|留言).{0,50}(?:公开|展示给|他人|别人|好友|分享|分发)/i,
  '东方玄学':/八字|算命|风水|辟邪|改运|看相/, '军事':/军事|军情|征兵|作战推演/, '新闻时政':/新闻|时政|政治人物/,
  '法律':/法律|法规|诉讼/, '棋牌赌博':/棋牌|赌博|博彩|彩票|押注|筹码|捕鱼|兑换现金|提现/, '负面内容':/殡葬|暴力|血腥|恶性事件/,
  '广告营销':/下单|广告|营销|预订|购物|留资|团购/, '三方引流':/加微信|第三方引流|三方引流|站外|外链|加群|引流/,
}
export const admission = topic => Object.entries(restricted).map(([category,re]) => ({category,risk:re.test(topic)}))

function cli() {
  if (process.platform !== 'win32') return ['interest-card-cli']
  for (const dir of process.env.PATH.split(';').filter(Boolean)) {
    const entry = path.join(dir,'node_modules/@open-dy/interest-card-cli/dist/bin/interest-card-cli.js')
    if (fs.existsSync(entry)) return [process.execPath, entry]
    const exe = path.join(dir,'interest-card-cli.exe')
    if (fs.existsSync(exe)) return [exe]
  }
  throw Object.assign(new Error('未安装 interest-card-cli'),{code:'ENOENT'})
}
function arg(value, label) {
  check(typeof value === 'string' && value.trim() && !/^[-\s]|[\r\n\0]/.test(value),`缺少或无效参数：${label}`)
  return value
}
export function parameters(id, w, p) {
  const get = k => arg(p[k],k)
  const value = (k,flag=k) => [`--${flag}`, get(k)]
  const caller = () => {
    const agent = process.env.CODEX_THREAD_ID ? 'codex' : process.env.CLAUDECODE ? 'claude-code' : p.caller
    if (!agent) return []
    check(/^[a-z][a-z0-9-]*$/.test(agent),'调用方标识无效')
    return [`--caller-agent=${agent}`,...(p.callerModel ? [`--caller-model=${get('callerModel')}`] : [])]
  }
  const commands = {
    upgradeCheck:()=>['upgrade','--check'], 'project.status':()=>['status',...(p.runtime ? ['--runtime']:[])],
    'project.list':()=>['list','--page',String(p.page || 1),'--page-size','50'],
    'project.createBlank':()=>['create','--blank',...caller()], 'project.pull':()=>['pull',get('project'),inside(folder,w.slug),...caller()],
    'project.rename':()=>['rename',...value('name')], 'sync.push':()=>['push',...value('message'),...caller()],
    'deps.three':()=>['deps','add','@open-dy/threejs@0.1.1',...(p.target==='opencard'?['--target','opencard']:[])],
    verify:()=>['verify',...(p.full ? ['--full']:[])], preview:()=>['preview'], share:()=>['publish','share'],
    'meta.read':()=>['publish','config'], 'meta.write':()=>['publish','config',...['name','summary','icon','search-alias','search-tag','visibility'].flatMap(k=>p[k]?value(k):[])],
    channel:()=>['publish','check'], precheck:()=>['precheck'], submit:()=>['publish','submit',...value('version','code-version')],
    'submit.resume':()=>['publish','submit','--confirm-id',get('confirmId'),'--wait'],
    'review.status':()=>['review','status','--limit','20'], 'review.watch':()=>['review','status','--watch'],
    'review.withdraw':()=>['review','withdraw',...value('version-id'),...value('reason')], 'task.status':()=>['publish','task','status'],
    'task.cancel':()=>['publish','task','cancel',...value('task-id')], 'task.now':()=>['publish','task','now',...value('task-id')],
    metrics:()=>['data','metrics'], logs:()=>['logs','--errors'], 'domain.list':()=>['capability','domain','list'],
    'privacy.get':()=>['capability','privacy','get'], 'cloud.status':()=>['capability','cloud','status'],
    'assets.transfer':()=>['transfer-file',get('file')], 'assets.buildBackground':()=>['asset','card-background',get('file')],
    'cover.inspect':()=>['cover','inspect'], 'cover.anchor':()=>['cover','anchor','--mode','3x4','--panel-style','poster'],
    'cover.guide':()=>['cover','outpaint-guide',...value('file','core')], 'cover.inspectCandidate':()=>['cover','inspect-candidate',...value('file','image')],
    'cover.save':()=>['cover','save',...value('candidate'),...value('review')],
    'browser.open':()=>['browser','open',...(p.landing ? ['--page','landing']:[]),...value('name','shot')],
    'browser.shot':()=>['browser','shot',...(p.face?['--area','face']:[]),...value('name'),...(p.full ? ['--full']:[])],
    'browser.read':()=>['browser','read','map'], 'browser.console':()=>['browser','read','console','--level','error'],
    'browser.act':()=>['browser','act','click',...value('target'),...value('expect'),...value('name','shot')], 'browser.close':()=>['browser','close']
  }
  check(Object.hasOwn(commands,id), '不支持的能力')
  return [...commands[id](),...(id.startsWith('browser.') ? ['--session',get('session')] : []),'--json']
}
export async function execute(w, id, p={}) {
  if (id === 'project.attach') {
    const data=binding(w.slug)
    return data ? {ok:true,data} : {ok:false,error:{code:'NO_PROJECT',message:'请先拉取工程'}}
  }
  if (id === 'project.pull') {
    const dest=inside(folder,slugOf(w.slug))
    fs.mkdirSync(folder,{recursive:true})
    if (fs.existsSync(dest) && fs.readdirSync(dest).length) return {ok:false,error:{code:'NOT_EMPTY',message:'目标目录非空，禁止覆盖'}}
  }
  const args = parameters(id,w,p)
  const cwd = ['upgradeCheck','project.list','project.createBlank','project.pull'].includes(id) ? root : inside(folder,slugOf(w.slug))
  let stdout, failed
  try {
    const [exe,...prefix] = cli()
    ;({stdout} = await exec(exe,[...prefix,...args],{cwd,windowsHide:true,maxBuffer:12*1024*1024,timeout:['precheck','verify','review.watch','submit','submit.resume'].includes(id)?900000:id==='preview'?240000:90000}))
  } catch (e) { stdout=e.stdout; failed=e.killed?'TIMEOUT':String(e.code || 'CLI_FAILED') }
  let raw
  try { raw = JSON.parse(stdout) } catch { return {ok:false,error:{code:failed||'INVALID_JSON',message:'未收到有效平台回执，请检查 CLI、登录和网络'}} }
  if (failed || raw?.ok !== true || (!raw.data && !raw.protocol)) return {ok:false,error:clean({code:raw?.error?.code||raw?.code||failed||'CLI_FAILED',message:raw?.error?.message,hint:raw?.error?.details?.hint})}
  if (raw.protocol && id.startsWith('browser.')) return normalize(id,raw)
  if ((raw.data.projectId && w.projectId && raw.data.projectId !== w.projectId) || (w.conversationId && raw.data.conversationId && w.conversationId !== raw.data.conversationId)) return {ok:false,error:{code:'BINDING_MISMATCH',message:'平台回执与工程绑定不符'}}
  return normalize(id,raw.data)
}
