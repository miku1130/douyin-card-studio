import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { base, inside, load, locked, root } from '../core/state.mjs'
import { bound, platform, requireOK } from './library.mjs'

const exec=promisify(execFile)
const sessions=new Map()
const idle=3*60*1000

export function png(file) {
  const bytes=fs.readFileSync(file)
  requireOK(bytes.length<8*1024*1024 && bytes.toString('hex',0,8)==='89504e470d0a1a0a','未收到有效的预览图',502)
  return bytes.toString('base64')
}
async function close(s) {
  if(!s || sessions.get(s.owner)!==s) return
  if(s.busy) { s.closing=true; return }
  sessions.delete(s.owner)
  clearTimeout(s.timer)
  if(bound(s.work)) await platform(s.work,'browser.close',{session:s.session}).catch(()=>{})
}
export function disconnect(owner) { return close(sessions.get(owner)) }
export function stopSessions() { return Promise.all([...sessions.values()].map(close)) }

export function coordinates(x,y) {
  requireOK([x,y].every(v=>Number.isInteger(v) && v>=0) && x<375 && y<812,'点击位置超出画面')
  return `xy:${x},${y}`
}
// 与正式验收的 wf-* 会话隔离。只允许打开两种页面、单击当前帧和重新取图，不接收任意 CLI 参数。
export async function sandbox(owner,slug,action,input) {
  let s=sessions.get(owner)
  if(action==='close') {
    if(s?.slug===slug && s.view===input.view) await close(s)
    return {}
  }
  requireOK(!s?.busy,'上一条沙箱操作还在进行',409)
  const open=action==='card'||action==='landing'
  requireOK(typeof input.view==='string' && /^[a-f0-9-]{8,48}$/.test(input.view),'无效的页面标识')
  if(open) {
    requireOK(sessions.size<6 || s,'请先关闭不再使用的沙箱',429)
    if(s) await close(s)
    const work=load(slug)
    requireOK(bound(work),'请先核对工程绑定')
    s={owner,work,slug,view:input.view,session:'studio-'+randomUUID().slice(0,12),frame:0}
    sessions.set(owner,s)
  } else {
    requireOK(s?.slug===slug && s.view===input.view && s.frame===input.frame && !s.closing,'画面已失效，请重新连接沙箱',409)
  }
  s.busy=true
  clearTimeout(s.timer)
  try {
    return await locked(slug,async()=>{
      const w=load(slug)
      requireOK(bound(w) && w.projectId===s.work.projectId,'绑定有变化，请重新核对',409)
      let result
      if(open) {
        const status=await platform(w,'project.status')
        requireOK(status.loggedIn && !status.conflicts.length,'请在电脑上核对登录和同步冲突',409)
        requireOK(!status.changed.length && !status.deleted.length && !status.pendingCommit,'本地有未同步的变更，请先核对版本。本站不会自动上传。',409)
        requireOK(!w.release.pending && !w.release.task && !w.release.inFlight && w.release.meta?.workStatus!=='non_compliant','当前发布状态不允许测试，请先核对审核记录',409)
        result=await platform(w,'browser.open',{session:s.session,name:'screen',landing:action==='landing'})
      } else if(action==='tap') {
        result=await platform(w,'browser.act',{session:s.session,target:coordinates(input.x,input.y),expect:'stable',name:'screen'})
        requireOK(result.confirmed,'操作未确认，已停止本次会话，未重复点击',502)
      } else {
        requireOK(action==='shot','不支持的沙箱操作')
        result=await platform(w,'browser.shot',{session:s.session,name:'screen'})
      }
      const file=result.artifacts?.find(f=>path.basename(f)==='screen.png')
      requireOK(file,'没有收到沙箱画面',502)
      const dir=inside(root,`${w.projectDir}/.dycard/artifacts/browser/${s.session}`)
      return {image:png(inside(dir,file)),frame:++s.frame}
    })
  } catch(e) {
    s.closing=true
    throw e
  } finally {
    s.busy=false
    if(s.closing) await close(s)
    else s.timer=setTimeout(()=>close(s),idle).unref()
  }
}

// 真机码沿用工作流的版本与绑定检查，只向发起请求的工作台返回图片，不提供文件路径或扫码链接。
export async function preview(w) {
  let result
  try {
    const {stdout}=await exec(process.execPath,[path.join(base,'wf.mjs'),'preview',w.slug,'--json'],{cwd:root,windowsHide:true,timeout:600000})
    result=JSON.parse(stdout).privateOutput
  } catch {
    requireOK(false,'未生成真机码。请核对登录、未同步变更和审核状态。',502)
  }
  requireOK(result?.qrImagePath,'平台没有返回真机码',502)
  const dir=inside(root,w.projectDir+'/.dycard/preview')
  return {image:png(inside(dir,result.qrImagePath)),expires:result.expiresAtText||result.expiresAt||result.validUntil}
}
