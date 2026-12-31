import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { randomUUID, randomInt } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { base, inside, load, slugOf } from '../core/state.mjs'
import { art, bound, catalog, game, lastShot, requireOK, review, syncProjects, thumbnail } from './library.mjs'
import { disconnect, preview, sandbox, stopSessions } from './sandbox.mjs'
import { manage, continueLocal } from './manage.mjs'
import { continuationRoute, navigation, handoffFailure, browserId } from './release-ops.mjs'

const port=8316
const board=path.join(base,'board')
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png'}
const phones=new Map()
let lan, address, until, timer
function addresses() {
  return Object.values(os.networkInterfaces()).flat().filter(a=>!a.internal && a.family==='IPv4' && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a=>a.address)
}
function sharing() {
  return {addresses:addresses(),address,until,phones:[...phones.values()].map(({number,allowed})=>({number,allowed}))}
}
function stopSharing() {
  clearTimeout(timer)
  lan?.close()
  lan?.closeAllConnections()
  lan=address=until=undefined
  for(const id of phones.keys()) disconnect(id)
  phones.clear()
}
async function startSharing(ip) {
  requireOK(!lan && addresses().includes(ip),'请选择此电脑当前使用的局域网地址')
  lan=server(ip,true)
  try {
    await new Promise((resolve,reject)=>lan.once('error',reject).listen(port,ip,resolve))
  } catch {
    stopSharing()
    requireOK(false,'无法打开局域网端口，请检查网络设置')
  }
  address=ip
  until=Date.now()+1800000
  timer=setTimeout(stopSharing,1800000).unref()
}
function json(res,data,status=200) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
function file(res,f) {
  requireOK(f && fs.statSync(f,{throwIfNoEntry:false})?.isFile(),'文件不存在',404)
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]})
  fs.createReadStream(f).on('error',()=>res.destroy()).pipe(res)
}
async function body(req) {
  let text=''
  for await(const part of req) {
    text+=part
    requireOK(text.length<=1024,'请求过长',413)
  }
  let value
  try { value=JSON.parse(text) } catch {}
  requireOK(value && typeof value==='object' && !Array.isArray(value),'参数格式错误')
  return value
}
function work(slug) {
  try { return load(slugOf(slug)) } catch { requireOK(false,'没有找到作品',404) }
}
export function validate(req,host) {
  requireOK(req.headers.host===host && /^\/(?!\/)/.test(req.url),'只允许本站访问',403)
  requireOK(['GET','POST'].includes(req.method),'不支持的请求方法',405)
  const entry=req.method==='GET' && req.url==='/' && req.headers['sec-fetch-mode']==='navigate'
  requireOK(entry || !['cross-site','same-site'].includes(req.headers['sec-fetch-site']),'只允许本站访问',403)
  if(req.method==='POST') requireOK(req.headers.origin===`http://${host}` && req.headers['content-type']==='application/json','请从本站发起操作',403)
}
async function handle(req,res,ip,mobile) {
  const local=ip==='127.0.0.1' && req.headers.host===`localhost:${req.socket.localPort}`
  const host=(local?'localhost':ip)+':'+req.socket.localPort
  validate(req,host)
  const writable=()=>!mobile && ip==='127.0.0.1' && (process.env.STUDIO_WRITES??'enabled')==='enabled'
  const url=new URL(req.url,'http://'+host), route=url.pathname, post=req.method==='POST'
  const policy="default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'"
  res.setHeader('Content-Security-Policy',policy)
  const cookie=browserId(req)
  const jump=continuationRoute.exec(req.url)
  if(jump){
    if(!cookie||!writable()||!navigation(req))return handoffFailure(res,403)
    const [,slug,version,ref]=jump
    try{await continueLocal(work(slug),cookie,{version,ref,res},writable)}
    catch{if(!res.headersSent)handoffFailure(res)}
    return
  }
  let owner=cookie
  if(!post && route==='/') {
    if(!cookie || mobile && !phones.has(cookie)) {
      owner=randomUUID()
      res.setHeader('Set-Cookie',`studio=${owner}; HttpOnly; SameSite=Strict; Path=/`)
    }
    return file(res,path.join(board,'studio.html'))
  }
  if(!post && ['/studio.css','/studio.js','/manage.js'].includes(route)) return file(res,inside(board,route.slice(1)))
  if(!post && route==='/health') return json(res,{ok:true})
  requireOK(owner,'请重新打开作品库',401)
  if(mobile && (!phones.get(owner)?.allowed || phones.get(owner).ip!==req.socket.remoteAddress)) {
    if(post && route==='/api/pair') {
      requireOK(phones.size<12 || phones.has(owner),'连接请求过多，请先在电脑上关闭并重新开启',429)
      if(!phones.has(owner)) {
        let number
        do { number=randomInt(1000,10000) } while(sharing().phones.some(p=>p.number===number))
        phones.set(owner,{ip:req.socket.remoteAddress,number,allowed:false})
      }
      return json(res,{number:phones.get(owner).number})
    }
    return json(res,{pair:true},401)
  }
  const data=post?await body(req):{}
  if(!mobile && route==='/api/sharing') {
    if(post) {
      if(data.start) await startSharing(data.start)
      else if(data.stop) stopSharing()
      else {
        const entry=[...phones].find(([,p])=>p.number===data.number)
        requireOK(entry,'配对请求已失效')
        if(data.approve===true) entry[1].allowed=true
        else { phones.delete(entry[0]); disconnect(entry[0]) }
      }
    }
    return json(res,sharing())
  }
  if(!post && route==='/api/works') return json(res,{...catalog(),mobile,writes:writable()})
  if(post && route==='/api/sync') {
    requireOK(!mobile,'仅限本机同步',403)
    await syncProjects()
    return json(res,{...catalog(),mobile,writes:writable()})
  }
  const api=/^\/api\/works\/([a-z0-9_-]+)\/(review|manage|preview|card|landing|tap|shot|close)$/.exec(route)
  if(post && api) {
    const [,slug,action]=api, w=work(slug)
    requireOK(bound(w),'此作品尚未绑定抖音工程')
    if(action==='manage') {
      requireOK(!mobile,'局域网访客只允许试玩',403)
      return json(res,await manage(w,data,{writable:writable(),owner}))
    }
    if(action==='review') return json(res,await review(w))
    if(action==='preview') {
      requireOK(!mobile,'请在电脑上生成真机码',403)
      return json(res,await preview(w))
    }
    return json(res,await sandbox(owner,slug,action,data))
  }
  const asset=/^\/(art|card|landing|play)\/([a-z0-9_-]+)$/.exec(route)
  if(!post && asset) {
    const [,kind,slug]=asset, w=work(slug)
    if(kind==='play') {
      res.setHeader('Content-Security-Policy',"sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data: blob:; media-src data: blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
      const page=gamePage(slug)
      requireOK(page,'没有独立原型',404)
      res.writeHead(200,{'Content-Type':mime['.html']})
      return res.end(page)
    }
    if(kind==='art') {
      const source=art(w)
      requireOK(source,'暂无封面',404)
      const image=await thumbnail(source)
      res.writeHead(200,{'Content-Type':image.type,'Cache-Control':'private, max-age=300'})
      return res.end(image.bytes)
    }
    const shot=lastShot(w,kind)
    if(!shot) { res.writeHead(204); return res.end() }
    res.setHeader('Last-Modified',new Date(shot.time).toUTCString())
    return file(res,shot.file)
  }
  requireOK(false,'没有此入口',404)
}
export function gamePage(slug) {
  const html=game(slug)
  return html?fs.readFileSync(html):null
}
export function server(ip='127.0.0.1',mobile=false) {
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    try { await handle(req,res,ip,mobile) }
    catch(e) {
      if(res.headersSent) return res.destroy()
      json(res,{error:e.status?e.message:'操作未完成，请检查工程是否正被占用'},e.status||500)
    }
  })
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const app=server().listen(port,'127.0.0.1',()=>console.log(`卡片工作台 http://127.0.0.1:${port} · 仅本机`))
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
    stopSharing()
    app.close()
    await stopSessions()
  })
}
