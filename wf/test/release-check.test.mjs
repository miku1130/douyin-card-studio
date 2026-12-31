import {test,after,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {registerHooks} from 'node:module'
import {crc32,deflateSync} from 'node:zlib'

// 在独立目录加载同一份服务代码；没有真实账号、工程、发布工具或浏览器。
const tmp=fs.realpathSync(fs.mkdtempSync(fileURLToPath(new URL('../../.board-check-',import.meta.url))))
const old={cwd:process.cwd(),path:process.env.PATH,writes:process.env.STUDIO_WRITES}
const src=fileURLToPath(new URL('../',import.meta.url))
const put=(file,v)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.isBuffer(v)?v:JSON.stringify(v))}
const load=name=>import(pathToFileURL(path.join(tmp,'wf',name+'.mjs')))
for(const sub of ['core','tools','adapters/douyin-card','board']){
 const names=sub==='board'?['server','manage','library','sandbox','release-ops'].map(s=>s+'.mjs'):fs.readdirSync(path.join(src,sub)).filter(f=>f.endsWith('.mjs'))
 for(const f of names)put(path.join(tmp,'wf',sub,f),fs.readFileSync(path.join(src,sub,f)))
}
process.chdir(tmp)
process.env.PATH=tmp
put(path.join(tmp,'interest-card-cli.exe'),Buffer.alloc(0))
put(path.join(tmp,'wf/config.json'),{default:{agent:'test'}})
const calls=[]
let data
const id='card_123_ext',slug='trial',title='纸影寻灯',commitId='offline-commit',codeVersion='V7'
const localDir=path.join(tmp,'douyin',slug),serviceDir=path.join(tmp,'projects',slug),ledger=path.join(tmp,'works',slug)
const imageUrl='https://lf-aihub.douyinpic.com/fixture.png'
const mark='offline-private-marker'
const request=async(exe,args)=>{
 const start=args.findIndex(x=>['upgrade','publish','status','review','precheck','verify','browser'].includes(x))
 const key=args.slice(start,start+(['publish','review','browser'].includes(args[start])?2:1)).join(' ')
 calls.push(key)
 if(key.startsWith('browser ')||!(key in data))throw Error('unexpected offline command')
 if(key==='publish submit')assert.deepEqual(args.slice(start,start+4),['publish','submit','--code-version',codeVersion])
 const result=data[key]
 return {stdout:JSON.stringify(result?{ok:true,data:result}:{ok:false,error:{code:'CARD_UNAVAILABLE'}})}
}
// 拦截所有复制模块的外部命令调用，包括意外引入的命令；绝不透传。
globalThis.__offlineRelease=request
const hooks=registerHooks({resolve(spec,ctx,next){
 if(spec==='node:child_process'&&ctx.parentURL?.startsWith(pathToFileURL(tmp).href)){
  const code=`import {promisify} from 'node:util';export function execFile(){throw Error('offline')};execFile[promisify.custom]=globalThis.__offlineRelease;export const spawn=execFile,spawnSync=execFile,execFileSync=execFile;`
  return {url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true}
 }
 return next(spec,ctx)
}})
after(()=>{
 hooks.deregister();delete globalThis.__offlineRelease
 process.chdir(old.cwd);process.env.PATH=old.path
 if(old.writes===undefined)delete process.env.STUDIO_WRITES;else process.env.STUDIO_WRITES=old.writes
 fs.rmSync(tmp,{recursive:true,force:true})
})
const {releaseOps}=await load('board/release-ops')
put(path.join(tmp,'wf/board/studio.html'),fs.readFileSync(path.join(src,'board/studio.html')))
const {manage,summary}=await load('board/manage'),{server}=await load('board/server')
const {normalize}=await load('adapters/douyin-card/normalize'),api=await load('adapters/douyin-card/index')
const {snapshot}=await load('core/remote'),{candidate}=await load('tools/evidence')
const {init,digest,day}=await load('core/state')
const w={slug,title,projectId:id,available:true,pulled:true}
const service=(record,op,b={},dir=serviceDir)=>releaseOps({w,id,op,b,dir,record,update:o=>Object.assign(record,o),local:async(...args)=>JSON.parse((await request('offline',args)).stdout).data})
const fields=c=>({confirmedVersion:c.version,checkedAt:c.checkedAt,confirmedTitle:title})
const intent=(r,c)=>service(r,'intent',{action:'submit',...fields(c)})
const commit=(r,t,b)=>service(r,'commit',{key:t.key,title,...b})
function png(){
 const chunk=(type,bytes)=>{const b=Buffer.alloc(12+bytes.length);b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000001000000010806000000','hex')),chunk('IDAT',deflateSync(Buffer.from([0,1,2,3,255]))),chunk('IEND',Buffer.alloc(0))])
}
function direct(){
 Object.assign(data['publish config'],{coverEditable:false,workStatus:'reusable',workAssociation:{status:'reusable'}})
 delete data['publish config'].coverUrl
 Object.assign(data['publish check'],{publishChannel:'direct_cli',canSubmit:true,canConfirm:false})
 data['publish submit']={projectId:id,status:'submitted',commitId,codeVersion}
}
beforeEach(()=>{
 process.env.STUDIO_WRITES='enabled';calls.length=0
 const precheckReceipt={commitId,codeVersion,directEligible:true,scriptPassed:true,pendingCloudRules:[],validUntil:new Date(Date.now()+600000).toISOString()}
 data={
  'upgrade':{latest:'1',current:'1',updateAvailable:false},
  status:{projectId:id,loggedIn:true,sandboxOnline:true,unsynced:{changed:[],deleted:[]},conflicts:[],pendingCommit:false},
  'review status':{projectId:id,versions:[],inFlight:false},'publish task':{projectId:id,task:null},
  'publish config':{projectId:id,appName:title,summary:'在场景中探索光影，寻找藏在画面不同位置的小灯笼。',searchAlias:['寻灯游戏'],searchTag:['寻找灯笼'],appIcon:imageUrl,coverUrl:imageUrl,coverEditable:true,workStatus:'first_publish',workAssociation:{status:'first_publish'},visibility:'public'},
  'publish check':{projectId:id,commitId,codeVersion,publishChannel:'confirm_modal',canSubmit:false,canConfirm:true,blockingReasons:[],precheckReceipt,checks:[{key:'work_item',severity:'info',ok:false},{key:'feed_assets',ok:true}]},
  verify:{projectId:id,full:true,status:'completed',exitCode:0},precheck:{projectId:id,precheckReceipt},
  'publish submit':{projectId:id,codeVersion,commitId,status:'awaiting_confirmation',confirmUrl:mark,userMessage:mark,confirmId:mark}
 }
 for(const dir of [localDir,serviceDir]){
  put(path.join(dir,'.dycard/project.json'),{projectId:id,projectName:title})
  put(path.join(dir,'config/card-routing.json'),{cardType:'post'})
  put(path.join(dir,'feed/feed-card.json'),{CardRenderMode:0,RecommendReasonPrefix:title,CardBackgroundUrl:imageUrl,BgMusicUrl:'https://lf-aihub.douyinvod.com/fixture.mp3',BgmConfig:{auto_play:true,landing_behavior:'pause',bgm_ducking_volume:0.2}})
 }
 put(path.join(ledger,'assets.json'),[])
})
async function prepared(){const r={};await service(r,'precheck',{confirm:title});calls.length=0;return r}
function localWork(){
 const work=Object.assign(init(slug,title,'douyin-card',6),w,{projectDir:'douyin/'+slug})
 const dto=(key,cmd)=>normalize(key,data[cmd]).data
 const channel=dto('channel','publish check')
 work.release={status:dto('project.status','status'),meta:dto('meta.read','publish config'),channel,...dto('review.status','review status'),task:null,targetCodeVersion:codeVersion,commitId,checkedOn:day(),checkedAt:new Date().toISOString()}
 const local=api.inspect(work),gate={pass:true,candidate:candidate(work,local),fingerprint:snapshot(work.release)}
 work.gates={S4:gate,S5:gate};work.musicReview={hash:local.musicHash,note:'隔离测试记录'}
 work.release.precheckReceipt={...channel.precheck,fingerprint:gate.fingerprint}
 put(path.join(ledger,'state.json'),work)
 return work
}
const local=(work,action,input={},writable=true)=>manage(work,{action,...input},{writable})
const submitArgs=(work,c)=>({revision:summary(work).revision,confirm:title,...fields(c)})
const item=(c,k)=>c.items.find(x=>x.kind===k)
const writes=()=>calls.filter(k=>k==='publish submit').length

test('共享服务预检齐全：只读检查，首发人工交接，不返回地址，按新审核记录回查',async()=>{
 const r=await prepared(),c=await service(r,'releaseCheck')
 assert.equal(c.canConfirm,true,c.blockers.join('；'));assert.equal(c.coverEditable,true)
 assert.deepEqual(calls,['status','review status','publish task','publish config','publish check'])
 assert.ok(c.items.every(i=>i.preview===null))
 const t=await intent(r,c),out=await commit(r,t,fields(c))
 assert.equal(out.status,'awaiting_confirmation');assert.equal(out.pending,true)
 assert.equal((await service(r,'releaseCheck')).pending,true)
 const inspect=await service(r,'inspect');assert.ok(!('confirmation' in inspect))
 assert.ok(!JSON.stringify([out,inspect,r,c]).includes(mark));assert.ok(!calls.some(k=>k.startsWith('browser')))
 await assert.rejects(commit(r,t,fields(c)))
 data['review status'].versions.push({codeVersion,commitId:'other',versionId:'id1',status:'success'})
 assert.equal((await service(r,'releaseCheck')).pending,true)
 data['review status'].versions.push({codeVersion,commitId,versionId:'id2',status:'success'})
 const after=await service(r,'releaseCheck');assert.equal(after.pending,false);assert.equal(after.canConfirm,false);assert.equal(writes(),1)
})
test('二次提交锁定沿用；原意图仅在最终提交附加三项仍可用',async()=>{
 direct();const r=await prepared(),c=await service(r,'releaseCheck')
 assert.equal(c.canConfirm,true,c.blockers.join('；'));assert.equal(item(c,'cover').remote,null);assert.match(item(c,'cover').reason,/锁定沿用/)
 const t=await service(r,'intent',{action:'submit'});await commit(r,t,fields(c));assert.equal(writes(),1)
})
test('缺项、未核实、异常回执、预检失效、错项目、旧卡、在审和任务均不能提交',async()=>{
 const r=await prepared(),m=data['publish config']
 for(const [key,k] of [['appIcon','icon'],['coverUrl','cover'],['appName','name'],['summary','summary'],['searchAlias','searchAlias'],['searchTag','searchTag']]){
  const value=m[key];m[key]=Array.isArray(value)?[]:''
  const c=await service(r,'releaseCheck');assert.equal(item(c,k).remote,false);assert.equal(c.canConfirm,false)
  delete m[key];const u=await service(r,'releaseCheck');assert.equal(item(u,k).remote,null);assert.equal(u.canConfirm,false);m[key]=value
 }
 for(const [obj,key,value] of [[m,'coverEditable',null],[m,'workStatus','non_compliant'],[data['publish check'],'canSubmit',true],[data['publish check'],'checks',[{key:'feed_assets',ok:false}]],[data['review status'],'inFlight',true],[data['publish task'],'task',{taskId:'fake'}],[data.status,'pendingCommit',true],[data['publish check'].precheckReceipt,'pendingCloudRules',['test']],[data['publish check'].precheckReceipt,'validUntil','2020-01-01'],[r.receipt,'expires',0]]){
  const old=obj[key];obj[key]=value;assert.equal((await service(r,'releaseCheck')).canConfirm,false,key);obj[key]=old
 }
 m.projectId='card_999_ext';await assert.rejects(service(r,'releaseCheck'));m.projectId=id
 data['publish config']=null;assert.equal(item(await service(r,'releaseCheck'),'icon').remote,null);data['publish config']=m
 put(path.join(serviceDir,'config/card-routing.json'),{});assert.equal((await service(r,'releaseCheck')).canConfirm,false);assert.equal(writes(),0)
})
test('共享服务确认防重放、超时、错名、错版、伪造时间以及两阶段之间的变化',async()=>{
 const r=await prepared(),c=await service(r,'releaseCheck')
 for(const patch of [{checkedAt:'fake'},{confirmedTitle:'另一个作品'},{confirmedVersion:'V9'}])await assert.rejects(service(r,'intent',{action:'submit',...fields(c),...patch}))
 const bare=await service(r,'intent',{action:'submit'});await assert.rejects(commit(r,bare,{}))
 const incomplete=await intent(r,c);await assert.rejects(commit(r,incomplete,{}))
 const t=await intent(r,c);await assert.rejects(service(r,'commit',{key:t.key,title:'其他',...fields(c)}));await assert.rejects(commit(r,t,fields(c)))
 const f=await intent(r,c);data['publish check'].commitId='other';await assert.rejects(commit(r,f,fields(c)));data['publish check'].commitId=commitId
 const saved=Date.now;try{Date.now=()=>saved()+121000;await assert.rejects(intent(r,c))}finally{Date.now=saved}
 assert.equal(writes(),0)
})
test('本地核验绑定工作流门禁；已转存与平台已保存独立，拒绝损坏图片和串用回执',async()=>{
 const work=localWork(),file='.tmp/icon.png',ref='works/trial/receipts/upload.json',src=png()
 put(path.join(localDir,file),src)
 const row={role:'icon',id:'art',file,sourceSha256:digest(src),url:imageUrl,ref}
 put(path.join(ledger,'assets.json'),[row]);put(path.join(tmp,ref),{action:'assets.transfer',ok:true,data:{projectId:id,uploaded:true,urlHash:digest(imageUrl),sourceSha256:row.sourceSha256}})
 const c=await local(work,'releaseCheck');assert.equal(c.canConfirm,true,c.blockers.join('；'))
 assert.equal(item(c,'transfer').remote,true);assert.ok(item(c,'icon').preview?.startsWith('data:'+'image/png;base64,'))
 put(path.join(tmp,ref),{action:'assets.transfer',ok:true,data:{projectId:id,uploaded:true}})
 assert.equal(item(await local(work,'releaseCheck'),'transfer').remote,null)
 delete data['publish config'].appIcon
 const missing=await local(work,'releaseCheck');assert.equal(item(missing,'icon').remote,null);assert.equal(item(missing,'icon').local,true);assert.equal(missing.canConfirm,false)
 put(path.join(tmp,ref),{ok:true,action:'assets.transfer',data:{uploaded:true,projectId:'card_999_ext'}})
 put(path.join(localDir,file),src.subarray(0,15));const bad=await local(work,'releaseCheck')
 assert.equal(item(bad,'transfer').remote,null);assert.equal(item(bad,'icon').preview,null);assert.equal(writes(),0)
})
test('本地锁内重查、手动确认，重复提交不产生第二次写，回执不含确认信息',async()=>{
 const work=localWork(),c=await local(work,'releaseCheck'),args=submitArgs(work,c)
 assert.equal(c.canConfirm,true,c.blockers.join('；'))
 await assert.rejects(local(work,'submit',{...args,confirm:'其他'}));await assert.rejects(local(work,'submit',{...args,checkedAt:'forged'}))
 assert.equal(writes(),0)
 const out=await local(work,'submit',args);assert.equal(out.status,'awaiting_confirmation');assert.equal(out.pending,true)
 await assert.rejects(local(work,'submit',args));assert.equal(writes(),1)
 for(const f of fs.readdirSync(ledger,{recursive:true}))if(fs.statSync(path.join(ledger,f)).isFile())assert.ok(!fs.readFileSync(path.join(ledger,f),'utf8').includes(mark))
 assert.ok(!JSON.stringify(out).includes(mark));assert.ok(!calls.some(k=>k.startsWith('browser')))
})
test('本地等待期间变版立即停止；只读人员无法触发提交或预检',async()=>{
 const work=localWork(),c=await local(work,'releaseCheck'),args=submitArgs(work,c)
 for(const op of ['submit','precheck','visibility'])await assert.rejects(local(work,op,args,false),{status:403})
 assert.equal((await local(work,'releaseCheck',{},false)).canConfirm,false)
 const next=await local(work,'releaseCheck');data['publish check'].codeVersion='V8'
 await assert.rejects(local(work,'submit',submitArgs(work,next)));assert.equal(writes(),0)
})
test('沉浸式不要求拼接标题或背景图，本地二次更新确认后直发一次',async()=>{
 direct()
 const file=path.join(localDir,'feed/feed-card.json'),feed=JSON.parse(fs.readFileSync(file))
 delete feed.CardBackgroundUrl;delete feed.RecommendReasonPrefix;feed.CardRenderMode=1;put(file,feed)
 const work=localWork(),c=await local(work,'releaseCheck')
 assert.equal(c.canConfirm,true,c.blockers.join('；'));assert.equal(item(c,'image').required,false)
 const out=await local(work,'submit',submitArgs(work,c));assert.equal(out.pending,true);assert.equal(writes(),1)
 assert.ok(!calls.some(k=>k.startsWith('browser')))
})
test('未拉取时可读远端配置，禁止依靠缓存放行',async()=>{
 const r=await prepared()
 const out=await releaseOps({w,id,op:'releaseCheck',b:{},dir:null,record:r,remote:async(...args)=>JSON.parse((await request('offline',args)).stdout).data,update:()=>assert.fail('不得写入')})
 assert.equal(out.canConfirm,false);assert.equal(item(out,'icon').local,null);assert.equal(item(out,'icon').remote,true)
 assert.equal(item(out,'image').reason,'卡面形态未核实');assert.equal(writes(),0)
})
test('提交结果未知保持锁定，不重试；确认期间撤掉写权限即拒绝',async()=>{
 const r=await prepared(),c=await service(r,'releaseCheck'),t=await intent(r,c)
 process.env.STUDIO_WRITES='disabled';await assert.rejects(commit(r,t,fields(c)),{status:403});assert.equal(writes(),0)
 process.env.STUDIO_WRITES='enabled';const ticket=await intent(r,c)
 data['publish submit']=null;await assert.rejects(commit(r,ticket,fields(c)));assert.equal(r.attempt.locked,true)
 assert.equal((await service(r,'releaseCheck')).pending,true);await assert.rejects(intent(r,c));assert.equal(writes(),1)
})
test('检查后配置变化、官方预检错版、状态与候选版本冲突均阻塞',async()=>{
 const r=await prepared(),c=await service(r,'releaseCheck'),t=await intent(r,c)
 const m=data['publish config'];m.summary+='新';await assert.rejects(commit(r,t,fields(c)));m.summary=m.summary.slice(0,-1)
 data['publish check'].precheckReceipt.codeVersion='V9';assert.equal((await service(r,'releaseCheck')).canConfirm,false)
 data['publish check'].precheckReceipt.codeVersion=codeVersion;data.status.codeVersion='V9';assert.equal((await service(r,'releaseCheck')).canConfirm,false)
 assert.equal(writes(),0)
})
test('隔离回环 HTTP 服务启动、健康、同源本地检查及写保护',async()=>{
 process.env.STUDIO_WRITES='disabled';localWork()
 const app=server();await new Promise((ok,no)=>app.once('error',no).listen(0,'127.0.0.1',ok))
 try{
  const origin='http://127.0.0.1:'+app.address().port
  assert.deepEqual(await (await fetch(origin+'/health')).json(),{ok:true})
  const post=action=>fetch(origin+'/api/works/trial/manage',{method:'POST',headers:{origin,'content-type':'application/json',cookie:'studio='+'a'.repeat(36)},body:JSON.stringify({action,writable:true})})
  const cross=await fetch(origin+'/api/works/trial/manage',{method:'POST',headers:{origin:'https://invalid.test','content-type':'application/json',cookie:'studio='+'a'.repeat(36)},body:JSON.stringify({action:'releaseCheck'})})
  assert.equal(cross.status,403);assert.equal(calls.length,0)
  const response=await post('releaseCheck');assert.equal(response.status,200);assert.equal((await response.json()).canConfirm,false)
  assert.equal((await post('submit')).status,403);assert.equal(writes(),0)
 }finally{await new Promise(ok=>app.close(ok))}
})

test('同源工作台经 HTTP 回查确认，拒绝缺项与第二次提交',async()=>{
 const work=localWork(),app=server()
 await new Promise((ok,no)=>app.once('error',no).listen(0,'127.0.0.1',ok))
 try{
  const origin='http://127.0.0.1:'+app.address().port
  const home=await fetch(origin+'/'),cookie=home.headers.get('set-cookie').split(';')[0]
  assert.equal(home.status,200)
  assert.equal((await fetch(origin+'/api/works')).status,401)
  const post=(action,params={})=>fetch(origin+'/api/works/trial/manage',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({action,...params})})
  const c=await (await post('releaseCheck')).json(),args=submitArgs(work,c)
  assert.equal(c.canConfirm,true)
  assert.equal((await post('submit',{...args,confirmedVersion:'V8'})).status,409)
  assert.equal((await post('submit',{...args,checkedAt:undefined})).status,409)
  assert.equal(writes(),0)
  const reply=await (await post('submit',args)).json()
  assert.equal(reply.status,'awaiting_confirmation');assert.equal(reply.pending,true)
  assert.ok(!JSON.stringify(reply).includes(mark))
  assert.equal((await post('submit',args)).status,409);assert.equal(writes(),1)
 }finally{await new Promise(ok=>app.close(ok))}
})

const navHeaders={'sec-fetch-site':'same-origin','sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1'}
// 全程只比较虚构回执，不把地址交给网络客户端、断言错误或测试日志。
const officialFixture=()=>new URL('/creator-micro/ai-application/creator?cli_publish=offline-only&space=fixture','https://creator.douyin.com').href
test('本地首发与重建：只允许同一浏览器真人导航，一次交接，十分钟失效',async()=>{
 const app=server();await new Promise((ok,no)=>app.once('error',no).listen(0,'127.0.0.1',ok))
 const origin='http://127.0.0.1:'+app.address().port
 const cookie=(await fetch(origin+'/')).headers.get('set-cookie').split(';')[0]
 const open=async(path,headers={})=>{
  // 使用原始 HTTP 请求，绝不跟随跳转。
  const http=await import('node:http')
  return new Promise((ok,no)=>http.get(origin+path,{headers:{...navHeaders,cookie,...headers}},res=>{
   res.resume();ok({code:res.statusCode,exact:res.headers.location===officialFixture()&&res.headers['referrer-policy']==='no-referrer'&&res.headers['cache-control'].includes('no-store')})
  }).on('error',no))
 }
 try{
  for(const kind of ['first_publish','deleted','invalid','observed']){
   data['publish config'].workStatus=kind==='deleted'?'deleted':'first_publish'
   data['publish submit'].confirmUrl=kind==='invalid'?'https://example.invalid/':officialFixture()
   const work=localWork(),post=async(action,args={})=>{
    const r=await fetch(origin+'/api/works/trial/manage',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({action,...args})})
    assert.equal(r.status,200);const text=await r.text();assert.ok(!text.includes('cli_publish')&&!text.includes(mark));return JSON.parse(text)
   }
   const before=writes(),c=await post('releaseCheck'),out=await post('submit',submitArgs(work,c))
   assert.equal(out.status,'awaiting_confirmation');assert.equal(writes(),before+1)
   if(kind==='invalid'){assert.equal(out.continuation,null);continue}
   assert.ok(out.continuation);const route='/api/works/trial/confirmation/V7/'+out.continuation
   assert.equal((await post('releaseCheck')).continuation,out.continuation)
   for(const h of [{cookie:''},{'sec-fetch-user':''},{'sec-fetch-site':'cross-site'},{purpose:'prefetch'},{'sec-purpose':'prefetch'},{'sec-fetch-mode':'cors'},{'sec-fetch-dest':'iframe'}])assert.equal((await open(route,h)).code,403)
   assert.notEqual((await open(route.replace('/trial/','/another/'))).code,303)
   process.env.STUDIO_WRITES='disabled'
   assert.equal((await open(route)).code,403);assert.equal((await post('releaseCheck')).continuation,null)
   process.env.STUDIO_WRITES='enabled'
   data['publish check'].commitId='changed'
   assert.notEqual((await open(route)).code,303);data['publish check'].commitId=commitId
   for(const file of fs.readdirSync(ledger,{recursive:true})){
    const pathName=path.join(ledger,file)
    if(fs.statSync(pathName).isFile()){
     const body=fs.readFileSync(pathName,'utf8')
     assert.ok(!body.includes('cli_publish')&&!body.includes(out.continuation)&&!body.includes(mark))
    }
   }
   assert.notEqual((await open(route,{cookie:'studio='+'f'.repeat(36)})).code,303)
   assert.notEqual((await open(route.replace('V7','V6'))).code,303)
   if(kind==='observed'){
    data['review status'].versions=[{versionId:'new',codeVersion,commitId,status:'success'}]
    assert.notEqual((await open(route)).code,303);assert.equal((await post('releaseCheck')).pending,false)
   }else if(kind==='deleted'){
    const saved=Date.now
    try{Date.now=()=>saved()+601000;assert.notEqual((await open(route)).code,303);assert.equal((await post('releaseCheck')).continuation,null)}finally{Date.now=saved}
   }else{
    const results=await Promise.all([open(route),open(route)])
    assert.deepEqual(results.filter(v=>v.code===303),[{code:303,exact:true}])
    assert.notEqual((await open(route)).code,303);assert.equal((await post('releaseCheck')).continuation,null)
   }
   assert.equal(writes(),before+1);assert.ok(!calls.some(k=>k.startsWith('browser')))
  }
 }finally{await new Promise(ok=>app.close(ok))}
})
