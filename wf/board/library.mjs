import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { inside, list, names, now, root, stage } from '../core/state.mjs'
import { binding, execute } from '../adapters/douyin-card/index.mjs'

const exec=promisify(execFile)
const games=inside(root,'games')
const images=new Map(), reviews=new Map()
let projects, syncedAt, syncing, checked=0

export function requireOK(ok,message,status=400) {
  if(!ok) throw Object.assign(new Error(message),{status})
}
export async function platform(w,id,params) {
  if(Date.now()-checked>3600000) {
    const version=await execute({},'upgradeCheck')
    requireOK(version.ok,'暂时无法检查抖音工具版本，请检查网络',503)
    requireOK(!version.data.updateAvailable,'请先在电脑上升级兴趣卡 CLI',503)
    checked=Date.now()
  }
  const r=await execute(w,id,params)
  const errors={CARD_AUTH_EXPIRED:'请在电脑上重新登录抖音',CLI_VERSION_TOO_OLD:'请在电脑上升级兴趣卡 CLI',
    CARD_RATE_LIMITED:'请求过于频繁，请稍后再试',TIMEOUT:'抖音响应超时，请稍后再试',BINDING_MISMATCH:'项目绑定已改变，请在电脑上核对',
    DEV_NOT_READY:'沙箱还未就绪，请稍后再试',CARD_SANDBOX_UNAVAILABLE:'沙箱暂不可用，请稍后重试',UNKNOWN_SCHEMA:'抖音返回的字段有变化，未更新数据'}
  requireOK(r.ok,errors[r.error?.code] || '抖音请求未完成，请检查网络和登录状态',502)
  return r.data
}
async function sync() {
  const all=new Map()
  for(let page=1;;page++) {
    const result=await platform({},'project.list',{page})
    requireOK(page===result.page && result.pageSize>0,'作品列表分页异常',502)
    for(const p of result.projects) all.set(p.id,p)
    if(page*result.pageSize>=result.total) {
      requireOK(all.size===result.total,'平台作品列表正在变动，请重新同步',502)
      break
    }
    requireOK(result.projects.length && page<100,'作品列表不完整',502)
  }
  projects=all
  syncedAt=now()
}
export function syncProjects() {
  return syncing??=sync().finally(()=>{syncing=null})
}
export function bound(w) {
  if(!w?.projectId || w.platform!=='douyin-card') return false
  const b=binding(w.slug)
  return b?.projectId===w.projectId && b.projectDir===w.projectDir && b.conversationId===w.conversationId
}
export function game(slug) {
  const file=inside(games,slug+'.html')
  return fs.statSync(file,{throwIfNoEntry:false})?.isFile()?file:null
}
export function art(w) {
  if(!bound(w)) return
  for(const f of ['.artifacts/interest-card-cover/cover.png','.tmp/icon.png','.tmp/icon-check.jpg','.tmp/icon.jpg','.tmp/art/icon.png']) {
    const file=inside(root,`${w.projectDir}/${f}`)
    if(fs.existsSync(file)) return file
  }
}
// 只接受官方预览的整卡和落地页截图，不把工程目录作为静态站点。
export function lastShot(w,kind) {
  if(!bound(w)) return
  const dir=inside(root,`${w.projectDir}/.dycard/artifacts/browser`)
  if(!fs.existsSync(dir)) return
  const pattern=kind==='card'?/^(?:.*-)?(?:card|post|open)(?:-v?\d+)?\.png$/:/^(?:.*-)?landing(?:-clean|-v?\d+)?\.png$/
  let latest
  for(const session of fs.readdirSync(dir,{withFileTypes:true})) {
    if(!session.isDirectory() || session.name.startsWith('.')) continue
    const folder=inside(dir,session.name)
    for(const name of fs.readdirSync(folder).filter(n=>pattern.test(n))) {
      const file=inside(folder,name), stat=fs.statSync(file,{throwIfNoEntry:false})
      if(stat?.isFile() && (!latest || latest.time<stat.mtimeMs)) latest={file,time:stat.mtimeMs}
    }
  }
  return latest
}
export function thumbnail(file) {
  const time=fs.statSync(file).mtimeMs
  if(images.get(file)?.time===time) return images.get(file).result
  const result=exec('magick',[file+'[0]','-thumbnail','640x640^','-gravity','center','-extent','640x400','-strip','-quality','82','webp:-'],
    {windowsHide:true,timeout:10000,encoding:'buffer'}).then(({stdout})=>({bytes:stdout,type:'image/webp'}))
    .catch(()=>({bytes:fs.readFileSync(file),type:file.endsWith('.jpg')?'image/jpeg':'image/png'}))
  images.set(file,{time,result})
  return result
}
export function reviewSummary(r) {
  const latest=r.submissions?.[0]
  const online=r.online?.publishVersion || r.onlineVersion || null
  const status=r.stale?'未核实':r.pending?'待确认':r.inFlight?'审核中':r.task?'定时发布':latest?.status==='failed'?'已驳回':latest?.status==='withdrawn'?'已撤回':online?'已发布':r.checkedAt?'未发布':'未核实'
  return {online,status,checkedAt:r.checkedAt,reason:status==='已驳回'?latest.reasons?.join('；'):undefined}
}
export async function review(w) {
  const result=await platform(w,'review.status')
  const summary=reviewSummary({...result,checkedAt:now()})
  reviews.set(w.projectId,summary)
  return summary
}
export function catalog() {
  const records=list(), ids=new Set(records.map(w=>w.projectId))
  const items=records.map(w=>{
    const project=projects?.get(w.projectId), fresh=reviews.get(w.projectId)
    const info=fresh && (!w.release.checkedAt || fresh.checkedAt>w.release.checkedAt)?fresh:reviewSummary(w.release)
    const file=art(w)
    return {slug:w.slug,title:project?.name||w.title,updatedAt:project?.updatedAt,stage:names[stage(w.stage)],
      version:w.release.targetCodeVersion,localName:w.title,art:file?fs.statSync(file).mtimeMs:null,
      h5:!!game(w.slug),linked:bound(w),...info}
  })
  items.sort((a,b)=>(b.updatedAt||b.checkedAt||'').localeCompare(a.updatedAt||a.checkedAt||''))
  const unlinked=projects?[...projects.values()].filter(p=>!ids.has(p.id)).map(p=>p.name):[]
  return {items,syncedAt,total:projects?.size,unlinked}
}
