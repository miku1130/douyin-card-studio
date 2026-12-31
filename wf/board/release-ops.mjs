import fs from 'node:fs'
import path from 'node:path'
import {crc32,inflateSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import {normalize} from '../adapters/douyin-card/normalize.mjs'
import {validConfirmation} from '../adapters/douyin-card/confirm.mjs'
import {clean} from '../core/receipt.mjs'
const actions={submit:'\u63D0\u4EA4\u5BA1\u6838',withdraw:'\u64A4\u56DE\u5BA1\u6838',now:'\u7ACB\u5373\u53D1\u5E03',cancel:'\u53D6\u6D88\u5012\u8BA1\u65F6',visibility:'\u4FEE\u6539\u5206\u53D1\u8303\u56F4',meta:'\u5199\u56DE\u53D1\u5E03\u8D44\u6599',push:'\u63A8\u9001\u670D\u52A1\u5668\u6539\u52A8'}
const pending=new Map()
// 官方一次性地址只存在当前进程的闭包里。页面只拿到与浏览器、候选、原任务绑定的本站标识。
const continuations=new Map()
export const continuationRoute=/^\/api\/works\/([a-z0-9_-]{1,80})\/confirmation\/(V\d{1,16})\/([0-9a-f-]{36})$/
export function navigation(req){
 const h=req.headers
 return req.method==='GET'&&h['sec-fetch-site']==='same-origin'&&h['sec-fetch-mode']==='navigate'&&
  h['sec-fetch-dest']==='document'&&h['sec-fetch-user']==='?1'&&!h.purpose&&!h['sec-purpose']
}
export function browserId(req){
 return req.headers.cookie?.match(/(?:^|; *)studio=([0-9a-f-]{36})(?:;|$)/)?.[1]
}
export function handoffFailure(res,status=409){
 res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'})
 res.end(status===403?'当前浏览器或权限不允许打开。请从提交作品的工作台本人点击。':'任务已交接、已过期、版本变化或暂时无法核实。请返回工作台回查原审核记录，不要重新提交。')
}
function discardLink(key){
 const prior=continuations.get(key)
 if(prior)clearTimeout(prior.timer)
 continuations.delete(key)
}
export function retainConfirmation(scope,id,w,owner,at,x,raw){
 const key=scope+':'+id
 discardLink(key)
 const expires=Date.parse(at)+600000
 if(!owner||!Number.isFinite(expires)||expires<=Date.now()||x.channel?.channel!=='confirm_modal'||x.meta?.coverEditable!==true)return null
 if(!validConfirmation(raw))return null
 const ref=randomUUID(),timer=setTimeout(()=>discardLink(key),expires-Date.now()).unref()
 continuations.set(key,{ref,timer,at,expires,owner,slug:w.slug,title:w.title,candidate:x.candidate,version:x.version,
  redirect(res){
   res.writeHead(303,{'Location':raw,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Length':0})
   res.end()
  }})
 return ref
}
export function acceptsNavigation(scope,id,w,owner,nav){
 const t=continuations.get(scope+':'+id)
 return !!t&&t.expires>Date.now()&&t.owner===owner&&t.slug===w.slug&&t.title===w.title&&t.version===nav.version&&t.ref===nav.ref
}
export function continuation(scope,id,w,owner,at,x,nav){
 const key=scope+':'+id,t=continuations.get(key)
 if(!t||!owner||owner!==t.owner||w.slug!==t.slug||t.at!==at)return null
 const {st,review,meta,channel,task,dirty,version,candidate}=x
 if(t.expires<=Date.now()||w.title!==t.title||version!==t.version||candidate!==t.candidate||dirty||
   st?.loggedIn!==true||st.sandboxOnline===false||st.codeVersion&&st.codeVersion!==version||st.commitId&&st.commitId!==channel?.commitId||
   task!==null||!review||review.inFlight||review.submissions.some(v=>['auditing','saving'].includes(v.status))||
   meta?.title!==w.title||meta.coverEditable!==true||['reviewing','non_compliant','reusable'].includes(meta.workStatus)||
   channel?.channel!=='confirm_modal'||channel.canConfirm!==true||channel.canSubmit!==false||channel.blocking.length||
   !channel.checks?.length||channel.checks.some(c=>c.ok!==true&&String(c.severity).toLowerCase()!=='info'))return null
 if(!nav)return t.ref
 requireState(nav.version===version&&nav.ref===t.ref&&!nav.res.destroyed,'原任务无法核实')
 discardLink(key)
 t.redirect(nav.res)
 return true
}
const digest=d=>createHash('sha256').update(JSON.stringify(d)).digest('hex')
function requireState(value,message){if(!value)throw Object.assign(Error(message),{status:409})}
const text=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n&&!/^[-\s]|[\r\n\0]/.test(v)
function dto(key,d){const r=normalize(key,d);requireState(r.ok,'\u5B98\u65B9\u5B57\u6BB5\u4E0D\u5B8C\u6574\uFF0C\u5DF2\u505C\u6B62');return r.data}
export function consume(key,id,title,at=Date.now()){
 const t=pending.get(key);pending.delete(key)
 requireState(t&&t.id===id&&t.expires>at&&t.title===title,'\u786E\u8BA4\u5DF2\u5931\u6548\u6216\u4F5C\u54C1\u540D\u4E0D\u5339\u914D\uFF0C\u8BF7\u91CD\u65B0\u6838\u5BF9')
 return t
}
export function issue(data,at=Date.now()){
 for(const [k,t] of pending)if(t.expires<=at||t.id===data.id)pending.delete(k)
 const key=randomUUID();pending.set(key,{...data,expires:at+120000});return key
}
export function assertSubmit(state,receipt,at=Date.now()){
 const {channel,candidate,version,meta,review,task,dirty}=state,p=channel.precheck
 requireState(!dirty&&!task&&!review.inFlight&&meta.workStatus!=='non_compliant','\u5B58\u5728\u672A\u540C\u6B65\u53D8\u66F4\u3001\u5BA1\u6838\u3001\u5012\u8BA1\u65F6\u6216\u53D7\u9650\u72B6\u6001')
 requireState(receipt&&receipt.candidate===candidate&&receipt.version===version&&receipt.expires>at,'\u8BF7\u91CD\u65B0\u6267\u884C\u672C\u7248\u672C\u5B8C\u6574\u6821\u9A8C\u4E0E\u9884\u68C0')
 requireState(p?.directEligible===true&&p.scriptPassed===true&&p.commitId===channel.commitId&&!p.pendingCloudRules.length&&!channel.blocking.length,'\u9884\u68C0\u51ED\u8BC1\u3001\u4E91\u89C4\u5219\u6216\u7269\u6599\u672A\u901A\u8FC7')
 requireState((channel.channel==='direct_cli'&&channel.canSubmit===true)||(channel.channel==='confirm_modal'&&channel.canConfirm===true),'\u5B98\u65B9\u901A\u9053\u672A\u5C31\u7EEA')
 requireState(meta.title&&meta.summary&&meta.icon&&(meta.cover||meta.coverEditable===false&&meta.workStatus==='reusable')&&meta.tags.length&&meta.aliases.length,'请补齐正式资料及封面')
}
// 检查记录只在当前进程有效，不能以客户端提供的时间戳自行签发。
const checks=new Map(), lifetime=120000
let lastCheck=0
const bytesHash=b=>createHash('sha256').update(b).digest('hex')
const validVersion=v=>typeof v==='string'&&/^V\d{1,16}$/.test(v)
const present=v=>typeof v==='string'&&!!v.trim()
const transferredUrl=v=>typeof v==='string'&&/^https:\/\/lf-aihub\.douyinpic\.com\/[^\s?#\\]+$/.test(v)
function fileBytes(dir,name,max){
 if(!dir||typeof name!=='string'||!name||name.includes('\\')||name.includes(':')||name.split('/').some(p=>!p||p==='.'||p==='..'))return null
 const file=path.join(dir,name),stat=fs.lstatSync(file,{throwIfNoEntry:false})
 if(!stat)return false
 if(!stat.isFile()||stat.size>max||fs.realpathSync(file)!==file)return null
 return fs.readFileSync(file)
}
function jsonFile(dir,name){
 const bytes=fileBytes(dir,name,1024*1024)
 return bytes?JSON.parse(bytes.toString().replace(/^\uFEFF/,'')):bytes
}
// 只预览固定位置的本地 PNG；校验块边界、校验和及解压尺寸，剔除元数据。
function pngPreview(buf){
 if(buf.length>2*1024*1024||buf.toString('hex',0,8)!=='89504e470d0a1a0a')return null
 const parts=[buf.subarray(0,8)],chunks=[]
 let width,height,channels
 for(let pos=8;pos+12<=buf.length;){
  const n=buf.readUInt32BE(pos),end=pos+12+n,type=buf.toString('latin1',pos+4,pos+8)
  if(end>buf.length||crc32(buf.subarray(pos+4,end-4))!==buf.readUInt32BE(end-4))return null
  if(pos===8){
   if(type!=='IHDR'||n!==13||buf[pos+16]!==8||buf.readUIntBE(pos+18,3)!==0)return null
   width=buf.readUInt32BE(pos+8);height=buf.readUInt32BE(pos+12);channels=({0:1,2:3,4:2,6:4})[buf[pos+17]]
   if(!channels||!width||!height||width>2048||height>2048)return null
  }else if(type==='IDAT')chunks.push(buf.subarray(pos+8,end-4))
  else if(type==='IEND'){
   if(n||end!==buf.length||!chunks.length)return null
   const row=1+width*channels,len=height*row
   const raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:len})
   if(raw.length!==len)return null
   for(let j=0;j<len;j+=row)if(raw[j]>4)return null
   return 'data:image/png;base64,'+Buffer.concat([...parts,buf.subarray(pos,end)]).toString('base64')
  }else if(!/^[a-z]/.test(type))return null
  if(['IHDR','IDAT'].includes(type))parts.push(buf.subarray(pos,end))
  pos=end
 }
 return null
}
function picture(dir,names,sha){
 let local=false
 if(!dir)return {local:null,preview:null}
 for(const name of names){
  try{
   const buf=fileBytes(dir,name,10*1024*1024)
   if(buf===false)continue
   if(!buf){local=null;continue}
   if(sha&&bytesHash(buf)!==sha)continue
   const preview=pngPreview(buf)
   if(preview||buf.length>24&&(buf.toString('hex',0,3)==='ffd8ff'&&buf.readUInt16BE(buf.length-2)===0xffd9||buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP'&&buf.readUInt32LE(4)+8===buf.length))return {local:true,preview}
   local=null
  }catch{local=null}
 }
 return {local,preview:null}
}
function assetsFor(w,dir,ledger){
 if(!ledger)return []
 const rows=jsonFile(ledger,'assets.json')
 if(rows===false)return []
 requireState(Array.isArray(rows)&&rows.length<=300,'素材账本异常')
 return rows.filter(a=>['subject','banner','icon'].includes(a.role)).map(a=>{
  const img=typeof a.file==='string'&&/^\.tmp\/.+\.(png|jpe?g|webp)$/i.test(a.file)?picture(dir,[a.file],a.sourceSha256):{local:null,preview:null}
  const prefix='works/'+w.slug+'/receipts/'
  const ref=typeof a.ref==='string'&&a.ref.startsWith(prefix)&&/^[\w.-]+\.json$/.test(a.ref.slice(prefix.length))?jsonFile(ledger,'receipts/'+a.ref.slice(prefix.length)):null
  const proof=ref?.ok===true&&ref.action===(a.role==='banner'?'assets.buildBackground':'assets.transfer')&&ref.data?.uploaded===true&&
   (!ref.data.projectId||ref.data.projectId===w.projectId)&&!a.rejected&&transferredUrl(a.url)&&/^[a-f0-9]{64}$/.test(a.sourceSha256)&&
   ref.data.urlHash===bytesHash(a.url)&&ref.data.sourceSha256===a.sourceSha256
  return {role:a.role,remote:proof?true:!a.url&&!a.ref?false:null,...img,identity:[a.id,a.sourceSha256,a.ref,bytesHash(String(a.url||''))]}
 })
}
function materials(w,meta,channel,dir,ledger,paper){
 const items=[],blocks=[]
 const add=(kind,label,required,remote,reason,local=null,preview=null)=>{
  items.push({kind,label,required,local,remote,preview,reason:reason||(remote===true?'平台已保存':remote===false?'平台未配置':'未核实')})
  if(required&&remote!==true)blocks.push(label+'：'+items.at(-1).reason)
 }
 const flag=key=>meta?.configured?.[key]??null
 const config=(key,value,valid)=>flag(key)===true?valid(value):flag(key)
 const words=(list,max)=>Array.isArray(list)&&list.length>0&&list.length<=max&&list.every(v=>present(v)&&[...v.trim()].length>=2&&[...v.trim()].length<=10)
 const title=meta?.title
 add('name','作品名称',true,config('appName',title,v=>v===w.title&&present(v)&&[...v].length<=20&&!/空白兴趣卡|初始兴趣卡|未命名|模板|示例/.test(v)),flag('appName')&&title!==w.title?'平台名称与目标不一致':null,present(paper?.name??w.title))
 add('summary','简介',true,config('summary',meta?.summary,v=>present(v)&&[...v.trim()].length<=120&&!/^(暂无|待填写|空白兴趣卡|示例简介)$/.test(v)),null,paper?present(paper.summary):null)
 add('searchAlias','搜索别名',true,config('searchAlias',meta?.aliases,v=>words(v,5)),null,paper?present(paper.aliases):null)
 add('searchTag','搜索标签',true,config('searchTag',meta?.tags,v=>words(v,10)),null,paper?present(paper.tags):null)
 let routing,feed,assets=[]
 try{routing=jsonFile(dir,'config/card-routing.json');feed=jsonFile(dir,'feed/feed-card.json');assets=assetsFor(w,dir,ledger)}catch{blocks.push('工程资料或素材凭证无法核实')}
 const post=routing?.cardType==='post',immersive=feed?.CardRenderMode===1
 if(feed&&!immersive&&(feed.RecommendReasonPrefix||'')+(feed.RecommendReasonSuffix||'')!==w.title)blocks.push('卡面标题与目标不一致')
 if(!post||routing?.isCardTypeUpdating||!feed||typeof feed!=='object'||Array.isArray(feed)||![undefined,0,1].includes(feed.CardRenderMode))blocks.push('请核实个人页作品适配与卡面形态')
 const passed=key=>channel?.checks?.find(c=>c.key===key)?.ok
 const icon=assets.find(a=>a.role==='icon'&&a.local)??picture(dir,['.tmp/icon.png','.tmp/icon-check.jpg','.tmp/icon.jpg','.tmp/art/icon.png'])
 const cover=picture(dir,['.artifacts/interest-card-cover/cover.png'])
 const locked=meta?.coverEditable===false&&meta.workStatus==='reusable'
 add('icon','图标',true,flag('appIcon'),passed('app_icon_asset')===false?'平台图标检查未通过':flag('appIcon')===false?'平台未保存图标':null,icon.local,icon.preview)
 add('cover','作品封面',!locked,flag('coverUrl'),locked?'已发布，锁定沿用原封面':meta?.coverEditable===false?'封面锁定，尚未核实可复用':flag('coverUrl')===false?'未上传或未保存封面':null,cover.local,cover.preview)
 const banner=assets.find(a=>a.role==='banner')
 const needsImage=!!feed&&!immersive
 const image=passed('feed_assets')
 const missingBackground=needsImage&&!transferredUrl(feed.CardBackgroundUrl)
 const imageStatus=missingBackground?false:typeof image==='boolean'&&present(feed?.CardBackgroundUrl)?image:null
 const imageReason=!feed?'卡面形态未核实':missingBackground?'缺少有效卡面背景图':immersive&&!feed.CardBackgroundUrl?'沉浸式卡面无需背景图':imageStatus===true?'平台卡面素材检查通过':imageStatus===false?'平台卡面素材检查未通过':'未核实'
 add('image','卡面图片',needsImage,imageStatus,imageReason,banner?.local??null,banner?.preview??null)
 for(const [i,a] of assets.entries())add('transfer',({icon:'图标',banner:'背景图',subject:'主体图'})[a.role]+'转存 '+(i+1),false,a.remote,a.remote===true?'已转存，非平台保存凭证':a.remote===false?'未上传（无转存记录）':'转存未核实',a.local)
 return {items,blocks,identity:digest([routing,feed,assets.map(a=>a.identity),paper])}
}
export function releaseCheck({w,id,dir,ledger,paper,x,receipt,writable,pending=false,blocks=[],scope='local',revision,confirmation,consumeCheck=false}){
 const {channel,meta,review,task,st,version,candidate}=x
 const m=materials(w,meta,channel,dir,ledger,paper)
 const errors=[...blocks,...m.blocks]
 if(!dir)errors.push('请先拉取并核实绑定')
 if(st?.codeVersion&&st.codeVersion!==version||st?.commitId&&st.commitId!==channel?.commitId)errors.push('工程与发布候选版本不一致')
 if(!writable)errors.push('当前为只读，禁止提交')
 if(pending)errors.push('上次提交待本人确认或结果待查，请刷新原审核记录，勿重复提交')
 if(!validVersion(version)||!present(channel?.commitId)||!st||st.loggedIn!==true||!review||task===undefined||!meta)errors.push('候选版本、登录或官方状态未核实')
 if(x.dirty)errors.push('存在未同步、冲突或待提交变更')
 if(review?.inFlight||task||review?.submissions.some(v=>['saving','auditing'].includes(v.status)))errors.push('存在在审版本或定时任务')
 if([review?.online,...(review?.submissions||[])].some(v=>v&&v.codeVersion===version&&(!v.commitId||v.commitId===channel?.commitId)&&v.status!=='withdrawn'&&v.status!=='failed')&&!(meta?.coverEditable===true&&meta.workStatus!=='first_publish'&&channel?.channel==='confirm_modal'))errors.push('当前版本已有发布或审核记录')
 // 以官方可编辑标志和确认通道判断重建，不猜测平台的重建状态枚举。
 const modal=meta?.coverEditable===true&&present(meta.workStatus)&&!['reusable','non_compliant','reviewing'].includes(meta.workStatus)
 const direct=meta?.coverEditable===false&&meta.workStatus==='reusable'
 if(!((modal&&channel?.channel==='confirm_modal'&&channel.canConfirm===true&&channel.canSubmit===false)||(direct&&channel?.channel==='direct_cli'&&channel.canSubmit===true&&channel.canConfirm===false)))errors.push('作品形态、封面权限或官方通道未就绪')
 if(channel?.blocking?.length||channel?.checks?.some(c=>c.ok!==true&&String(c.severity).toLowerCase()!=='info'))errors.push('官方发布检查存在阻塞项')
 const now=Date.now(),p=channel?.precheck
 if(!Array.isArray(channel?.checks)||!channel.checks.length)errors.push('官方素材检查未核实')
 if(!['private','public'].includes(meta?.visibility)||st?.sandboxOnline===false)errors.push('发布范围或沙箱状态未核实')
 const validReceipt=receipt?.version===version&&receipt?.candidate===candidate&&receipt?.expires>now
 const validCheck=p?.scriptPassed===true&&p.directEligible===true&&p.commitId===channel.commitId&&
  (p.codeVersion==null||p.codeVersion===version)&&(p.validUntil==null||Date.parse(p.validUntil)>now)&&
  !p.pendingCloudRules.length&&!p.skippedLegacyRules.length
 if(!validReceipt||!validCheck)errors.push('完整校验与预检未通过、已失效或不匹配')
 const key=JSON.stringify([scope,id,w.slug]),rev=digest([w.title,x.revision,revision,m.identity,m.items.map(({preview,...i})=>i),receipt])
 const blockers=[...new Set(errors)]
 for(const [k,v] of checks)if(v.expires<=now)checks.delete(k)
 let checkedAt
 if(confirmation){
  const t=checks.get(key)
  requireState(!blockers.length&&t&&t.rev===rev&&confirmation.checkedAt===t.checkedAt&&confirmation.confirmedVersion===version&&confirmation.confirmedTitle===w.title,'确认缺失、过期或作品状态已变化，请重新核对')
  if(consumeCheck)checks.delete(key)
  checkedAt=t.checkedAt
 }else{
  checkedAt=new Date(lastCheck=Math.max(now,lastCheck+1)).toISOString()
  checks.delete(key)
  if(!blockers.length)checks.set(key,{checkedAt,rev,expires:now+lifetime})
 }
 return {version:validVersion(version)?version:null,checkedAt,items:m.items,canConfirm:!blockers.length,blockers,coverEditable:typeof meta?.coverEditable==='boolean'?meta.coverEditable:null,pending:!!pending}
}
export async function readRelease(id,get,{partial=false}={}){
 const state={}
 for(const [field,key,args] of [['st','project.status',['status']],['review','review.status',['review','status','--limit','20']],['task','task.status',['publish','task','status']],['meta','meta.read',['publish','config']],['channel','channel',['publish','check']]]){
  try{
   const data=await get(key,...args)
   if(!data?.projectId&&partial)continue
   requireState(data?.projectId===id,'官方项目身份不符')
   state[field]=field==='task'?data.task:data
  }catch(e){if(!partial||e.status===409||e.status===403)throw e}
 }
 return releaseState(id,state)
}
export function releaseState(id,{st,review,task,meta,channel}){
 const version=channel?.codeVersion,commit=channel?.commitId
 const candidate=digest([id,version,commit,meta?.fingerprint]),dirty=!!(st&&(st.changed.length||st.deleted.length||st.conflicts.length||st.pendingCommit))
 const revision=digest([candidate,review?.submissions.map(v=>[v.versionId,v.status,v.commitId,v.codeVersion]),review?.inFlight,task,st?.changed,st?.deleted,st?.conflicts,st?.pendingCommit,channel?.channel,channel?.canSubmit,channel?.canConfirm,channel?.blocking,channel?.precheck,channel?.checks])
 return {version,candidate,revision,channel,st,review,task,meta,dirty}
}
async function inspect(local,id){
 const get=async(key,...args)=>{const raw=await local(...args);requireState(raw?.projectId===id,'\u5B98\u65B9\u9879\u76EE\u8EAB\u4EFD\u4E0D\u7B26');return dto(key,raw)}
 const x=await readRelease(id,get)
 requireState(x.st.loggedIn&&validVersion(x.version)&&present(x.channel.commitId),'无法核实版本或登录状态')
 return x
}
function getCommand(op,x,b,paper,receipt){
 const {st,task,review,meta,version}=x
 requireState(Object.hasOwn(actions,op),'\u672A\u5F00\u653E\u7684\u64CD\u4F5C')
 if(op==='withdraw'){
  const v=review.submissions.find(v=>['saving','auditing'].includes(v.status));requireState(review.inFlight&&v?.versionId&&text(b.reason,60),'\u672A\u627E\u5230\u5728\u5BA1\u7248\u672C\u6216\u7F3A\u5C11\u64A4\u56DE\u539F\u56E0')
  return {args:['review','withdraw','--version-id',String(v.versionId),'--reason',b.reason],target:v.codeVersion||v.showVersion||v.publishVersion,summary:'\u539F\u56E0\uFF1A'+b.reason}
 }
 if(op==='cancel'||op==='now'){
  requireState(task?.taskId&&task.codeVersion&&!review.inFlight,'\u6CA1\u6709\u53EF\u64CD\u4F5C\u7684\u5012\u8BA1\u65F6\u4EFB\u52A1')
  return {args:['publish','task',op,'--task-id',String(task.taskId)],target:task.codeVersion,summary:'\u539F\u5B9A\u65F6\u95F4\uFF1A'+task.publishTime}
 }
 requireState(!review.inFlight&&!task&&!st.conflicts.length,'\u6B63\u5728\u5BA1\u6838\u3001\u5012\u8BA1\u65F6\u6216\u5B58\u5728\u540C\u6B65\u51B2\u7A81')
 if(op==='submit'){
  assertSubmit(x,receipt);return {args:['publish','submit','--code-version',version],target:version,summary:x.channel.channel==='confirm_modal'?'\u9700\u672C\u4EBA\u7EE7\u7EED\u5728\u5B98\u65B9\u9875\u9762\u786E\u8BA4':'\u5C06\u76F4\u63A5\u5411\u6296\u97F3\u9001\u5BA1'}
 }
 if(op==='visibility'){
  requireState(['private','public'].includes(meta.visibility),'\u5206\u53D1\u8303\u56F4\u672A\u77E5');const next=meta.visibility==='public'?'private':'public';return {args:['publish','config','--visibility',next],target:version,summary:'\u4EC5\u4FEE\u6539\u5174\u8DA3\u5361\u5206\u53D1\uFF1A'+meta.visibility+' \u2192 '+next}
 }
 if(op==='meta'){
  requireState(text(paper?.name,20)&&text(paper.summary,120),'\u8BF7\u5148\u4FDD\u5B58\u540D\u79F0\u30011 \u81F3 120 \u5B57\u7684\u5355\u884C\u7B80\u4ECB')
  const args=['publish','config'],summary=[]
  for(const [key,flag] of [['name','--name'],['summary','--summary'],['aliases','--search-alias'],['tags','--search-tag']]){
   const current=key==='name'?meta.title:meta[key],next=paper[key]
   if((Array.isArray(current)?current.join('\u3001'):current)===next)continue
   requireState(text(next,120),'\u4E0D\u652F\u6301\u7A7A\u503C\u6E05\u9664\u6216\u7279\u6B8A\u5F00\u5934')
   if(Array.isArray(current)){
    const values=next.split(/[\u3001,\uFF0C]/).map(v=>v.trim());requireState(values.length===1,'\u5F53\u524D\u53EA\u5141\u8BB8\u5355\u4E2A\u65B0\u522B\u540D\u6216\u6807\u7B7E\uFF0C\u591A\u503C\u8BF7\u4FDD\u7559\u539F\u6837');args.push(flag,values[0])
   }else args.push(flag,next)
   summary.push(flag+'\uFF1A'+next)
  }
  requireState(summary.length,'\u8D44\u6599\u4E0E\u5B98\u65B9\u4E00\u81F4');return {args,target:version,summary:summary.join('\uFF1B')}
 }
 requireState(st.changed.length&&!st.deleted.length&&!st.pendingCommit&&text(b.message,16),'\u4EC5\u53EF\u63A8\u9001\u65E0\u5220\u9664\u3001\u65E0\u51B2\u7A81\u7684\u6539\u52A8\uFF0C\u6458\u8981\u6700\u591A 16 \u5B57')
 const files=st.changed.map(f=>{requireState(/^(src|opencard\/src|feed|config)\/[\w.\/-]+$/.test(f)&&!f.includes('..')&&!f.includes('/.'),'\u6587\u4EF6\u4E0D\u5728\u63A8\u9001\u8303\u56F4');return f})
 return {args:['push','--message',b.message],target:version,files,summary:files.join('\u3001')+'\uFF1B'+b.message}
}
export async function releaseOps({w,id,op,b,local,remote,dir,record,update}){
 const writable=()=>process.env.STUDIO_WRITES==='enabled'
 if(['intent','commit','precheck'].includes(op)&&!writable())throw Object.assign(Error('服务写保护已开启，未执行'),{status:403})
 const ticket=op==='commit'?consume(b.key,id,b.title):null
 const x=op==='releaseCheck'?await readRelease(id,async(key,...args)=>{
  if(!dir&&key==='project.status')throw Error('未拉取')
  const raw=await (dir?local:remote)(...args)
  if(!raw?.projectId)throw Error('官方项目身份未核实')
  requireState(raw.projectId===id,'官方项目身份不符')
  const result=normalize(key,raw)
  if(!result.ok)throw Error('官方字段不完整')
  return result.data
 },{partial:true}):await inspect(local,id),{channel,review,meta,task,st,version,candidate}=x
 if(ticket)requireState(ticket.expires>Date.now(),'确认已过期，请重新核对')
 const prior=record.attempt
 const observed=prior?.op==='submit'&&review?.submissions.some(v=>v.versionId&&v.codeVersion===prior.version&&(!prior.commit||!v.commitId||v.commitId===prior.commit)&&!prior.before.some(n=>String(n)===String(v.versionId)))
 if(observed&&prior.locked&&op==='inspect'&&writable())update({attempt:{...prior,locked:false,status:'已查到审核记录'}})
 const context={w,id,x,dir,paper:record.paper,writable:writable(),receipt:record.receipt,pending:prior?.locked&&!observed,revision:[prior?.submitted,prior?.at],blocks:prior?.submitted===candidate||prior?.submittedVersion===version?['该版本已提交，请查审核历史']:[]}
 if(op==='releaseCheck')return releaseCheck({...context,scope:'service'})
 if(op==='inspect'){
  return {version,channel:channel.channel,blocks:clean(channel.blocking),dirty:x.dirty,changed:st.changed.length,deleted:st.deleted.length,conflicts:st.conflicts.length,visibility:meta.visibility,editable:meta.coverEditable,inFlight:review.inFlight,task:task?.codeVersion,lock:prior?.locked&&!observed?prior.status:null,expires:record.receipt?.candidate===candidate?record.receipt.expires:null}
 }
 requireState(!prior?.locked,'\u4E0A\u6B21\u64CD\u4F5C\u5F85\u6838\u5B9E\uFF0C\u8BF7\u67E5\u8BE2\u539F\u8BB0\u5F55\uFF0C\u4E0D\u8981\u91CD\u53D1')
 if(op==='precheck'){
  requireState(b.confirm===w.title&&!x.dirty&&!task&&!review.inFlight,'\u8BF7\u6838\u5BF9\u540D\u79F0\u3001\u540C\u6B65\u72B6\u6001\u548C\u5BA1\u6838\u4EFB\u52A1')
  update({receipt:null});const verified=dto('verify',await local('verify','--full'));requireState(verified.full&&verified.passed&&!verified.skipped.length,'\u5B8C\u6574\u6821\u9A8C\u672A\u901A\u8FC7\u6216\u6709\u8DF3\u9879')
  const checked=dto('precheck',await local('precheck'))
  requireState((!verified.projectId||verified.projectId===id)&&(!checked.projectId||checked.projectId===id),'校验或预检项目不一致')
  const p=checked.precheck,after=await inspect(local,id)
  requireState(after.candidate===candidate&&!after.dirty&&p.commitId===channel.commitId&&(!p.codeVersion||p.codeVersion===version)&&p.scriptPassed===true&&p.directEligible===true&&!p.pendingCloudRules.length&&!p.skippedLegacyRules.length,'\u5019\u9009\u53D1\u751F\u53D8\u5316\u6216\u6709\u5F85\u6838\u5B9E\u89C4\u5219\uFF0C\u8BF7\u67E5\u8BE2\u5B98\u65B9\u68C0\u67E5')
  const expires=Date.parse(p.validUntil);requireState(expires>Date.now(),'\u672A\u83B7\u5F97\u53EF\u6838\u5B9E\u7684\u6709\u6548\u671F')
  update({receipt:{candidate,version,expires}});return {message:'\u5B8C\u6574\u6821\u9A8C\u548C\u5B98\u65B9\u9884\u68C0\u901A\u8FC7\uFF0C\u5C1A\u672A\u9001\u5BA1',version,validUntil:p.validUntil}
 }
 const input=ticket?.input||{op:b.action,reason:b.reason,message:b.message},cmd=getCommand(input.op,x,input,record.paper,record.receipt)
 if(input.op==='submit'){
  const provided=['checkedAt','confirmedTitle','confirmedVersion'].some(k=>Object.hasOwn(b,k))
  if(provided||ticket){
   // 意图可先申请，但最终写请求必须显式携带三项确认，不从旧意图补齐。
   requireState(provided&&(!ticket?.checkedAt||ticket.checkedAt===b.checkedAt),'请先核对发布资料并确认版本')
   releaseCheck({...context,scope:'service',confirmation:b,consumeCheck:!!ticket})
  }
 }
 const hashes=cmd.files?.map(f=>{const name=dir+'/'+f;requireState(fs.realpathSync(name)===name,'\u7981\u6B62\u94FE\u63A5\u6587\u4EF6');return createHash('sha256').update(fs.readFileSync(name)).digest('hex')})
 const rev=digest([x.revision,cmd,hashes,record.paper,record.attempt]);requireState(cmd.target,'\u672A\u6838\u5B9E\u76EE\u6807\u7248\u672C')
 if(op==='intent')return {key:issue({id,title:w.title,input,rev,checkedAt:b.checkedAt}),title:w.title,version:cmd.target,action:actions[input.op],summary:cmd.summary}
 requireState(ticket?.rev===rev&&w.title===ticket.title,'\u7248\u672C\u3001\u8D44\u6599\u6216\u5E73\u53F0\u72B6\u6001\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4')
 requireState(process.env.STUDIO_WRITES==='enabled','\u670D\u52A1\u5668\u5199\u4FDD\u62A4\u5DF2\u5F00\u542F\uFF0C\u672A\u6267\u884C')
 requireState(input.op!=='submit'||prior?.submitted!==candidate,'\u8BE5\u7248\u672C\u5DF2\u63D0\u4EA4\uFF0C\u8BF7\u67E5\u5BA1\u6838\u5386\u53F2')
 const attempt={op:input.op,version:cmd.target,commit:channel.commitId,submittedVersion:input.op==='submit'?version:prior?.submittedVersion,at:new Date().toISOString(),locked:true,status:'\u7ED3\u679C\u672A\u77E5\uFF0C\u5DF2\u9501\u5B9A',before:review.submissions.map(v=>v.versionId),submitted:input.op==='submit'?candidate:prior?.submitted}
 update({attempt,receipt:null})
 const d=await local(...cmd.args)
 if(input.op==='submit'){
  requireState(d&&(!d.projectId||d.projectId===id)&&(!d.codeVersion||d.codeVersion===version)&&(!d.commitId||d.commitId===channel.commitId),'提交目标待核实，禁止重发')
  if(d.status==='awaiting_confirmation'){
   update({attempt:{...attempt,status:'等待本人官方确认'}})
   return {pending:true,status:'awaiting_confirmation',message:'尚未送审。请本人在抖音创作者中心核对原作品并完成确认与安全验证，随后刷新审核记录，勿重复提交。'}
  }
  update({attempt:{...attempt,status:'已发起，待查询审核记录'}});return {pending:true,message:'已发起，请刷新审核记录，勿重复提交'}
 }
 const after=await inspect(local,id)
 if(input.op==='withdraw')requireState(!after.review.inFlight&&after.review.submissions.some(v=>String(v.versionId)===cmd.args[3]&&v.status==='withdrawn'),'\u64A4\u56DE\u5F85\u6838\u5B9E')
 if(['cancel','now'].includes(input.op))requireState(!after.task,'\u5012\u8BA1\u65F6\u64CD\u4F5C\u5F85\u6838\u5B9E')
 if(input.op==='visibility')requireState(after.meta.visibility===cmd.args[3],'\u5206\u53D1\u8303\u56F4\u5F85\u6838\u5B9E')
 if(input.op==='push')requireState(!after.dirty&&d.committed===true,'\u63A8\u9001\u5F85\u6838\u5B9E')
 if(input.op==='meta')for(let i=2;i<cmd.args.length;i+=2){const val=after.meta[{'--name':'title','--summary':'summary','--search-alias':'aliases','--search-tag':'tags'}[cmd.args[i]]];requireState((Array.isArray(val)?val.join('\u3001'):val)===cmd.args[i+1],'\u8D44\u6599\u56DE\u8BFB\u4E0D\u4E00\u81F4')}
 update({attempt:{...attempt,locked:false,status:'\u5DF2\u56DE\u8BFB'}});return {message:'\u5B98\u65B9\u64CD\u4F5C\u5DF2\u8FD4\u56DE\uFF0C\u5DF2\u56DE\u8BFB\uFF0C\u8BF7\u5237\u65B0\u5BA1\u6838\u4E0E\u8D44\u6599\u6838\u5BF9'}
}
