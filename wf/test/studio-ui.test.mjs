import {test} from 'node:test'
import {retainConfirmation,continuation,continuationRoute,navigation,browserId} from '../board/release-ops.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

const programs=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean)
const chrome=[process.env.STUDIO_TEST_CHROME,...programs.flatMap(root=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(name=>path.join(root,name))),
 ...(process.env.PATH||'').split(path.delimiter).filter(dir=>path.isAbsolute(dir)).flatMap(dir=>['chromium','google-chrome','chrome.exe','msedge.exe'].map(name=>path.join(dir,name)))].find(f=>f&&fs.statSync(f,{throwIfNoEntry:false})?.isFile())
const shots=process.env.STUDIO_TEST_SHOTS
const files=new Map(['studio.html','studio.js','manage.js','studio.css'].map(f=>[f,fs.readFileSync(new URL('../board/'+f,import.meta.url))]))
const titles=['云山小径','灯塔手记','星野观测站','秋日来信','海边散步','森林小屋','暮色山谷','清晨的花园','深蓝航线','日落以后','风铃小镇','橘子汽水','夜空漫游','雨后微光','纸上春天','河畔公园']
const names=['图标','卡面图片','作品封面','作品名称','简介','搜索别名','搜索标签','主体图转存 1']
async function until(fn,what){for(let i=0;i<160;i++){const r=await fn();if(r)return r;await delay(30)}throw Error('等待超时：'+what)}
// 只提供静态白名单文件和虚构样本，不加载工作区服务器、账本或浏览器配置。
test('隔离 Chrome · 双端发布与作品切换',{skip:!chrome&&'未发现 Chrome',timeout:90000},async t=>{
 if(shots)assert.equal(fs.realpathSync(shots),path.resolve(shots))
 const dir=fs.mkdtempSync(fileURLToPath(new URL('../../.board-ui-',import.meta.url))),calls=[],errors=[]
 let scenario='',stamp='',png,reviewed=false,flow,landed=0,redirects=0
 const fixture=new URL('/creator-micro/ai-application/creator?cli_publish=offline-only','https://creator.douyin.com').href
 const owner='a'.repeat(36)
 const server=http.createServer(async(req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname.slice(1)
  if(route==='offline-page'){landed++;res.end('offline');return}
  const jump=continuationRoute.exec('/'+route)
  if(jump){
   const [,slug,version,ref]=jump
   if(!flow||!navigation(req)||!browserId(req)||slug!==flow.work.slug){errors.push('未满足同源点击条件');res.writeHead(403);res.end();return}
   // 截住正式跳转响应，校验模拟地址完全一致后只向 Chrome 发送回环替代目标。
   const sink={writeHead(code,h){if(code!==303||h.Location!==fixture)errors.push('交接目标不符');redirects++;res.writeHead(303,{Location:'/offline-page','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})},end(){res.end()}}
   if(!continuation(flow.scope,slug,flow.work,browserId(req),flow.at,flow.x,{version,ref,res:sink})){res.writeHead(409);res.end()}
   return
  }
  let text='';for await(const part of req)text+=part
  const b=JSON.parse(text||'{}'),json=(x,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(x))}
  const file=route||'studio.html'
  if(files.has(file)){res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; base-uri 'none'",'Cache-Control':'no-store'});res.end(files.get(file));return}
  if(/^art\/demo(?:[0-9]|1[0-5])$/.test(route)){res.writeHead(200,{'Content-Type':'image/png'});res.end(Buffer.from(png[3+Number(route.split('demo')[1])].split(',')[1],'base64'));return}
  const at=new Date().toISOString(),items=titles.map((title,i)=>({slug:'demo'+i,title,localName:title,art:1,status:['开发中','已发布','审核中','已驳回'][i%4],version:'V8',linked:true,updatedAt:new Date(Date.UTC(2026,9,20-i)).toISOString()}))
  if(route==='api/works'&&req.method==='GET')return json({items,syncedAt:at,total:items.length,unlinked:[],mobile:scenario==='guest',writes:scenario!=='readonly'&&scenario!=='guest'})
  if(/^card\/demo[0-9]+$/.test(route)){res.writeHead(204);res.end();return}
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return json({error:'仅同源操作'},403)
  const [,slug,operation]=/^api\/works\/(demo\d+)\/(\w+)$/.exec(route)||[],op=operation==='manage'?b.action:operation
  if(operation==='preview'&&slug==='demo0'&&scenario==='preview'){
   calls.push({op,slug});return json({image:png[0].split(',')[1],expires:'离线测试'})
  }
  if(!slug||operation!=='manage'||scenario==='guest')return json({error:'意外路径'},404)
  const title=items.find(w=>w.slug===slug).title
  calls.push({op,b,slug,stamp})
  const summary='演示数据 · 沿着松林间的小径收集光点，解锁不同季节的山间风景。'
  if(op==='refresh'&&calls.some(c=>c.op==='submit'&&c.slug===slug))reviewed=true
  if(op==='info'||op==='refresh')return json({version:scenario==='drift'?'V9':'V8',revision:'offline-rev',description:summary,aliases:['山间散步'],tags:['收集光点'],review:{status:reviewed?'审核中':'开发中'},allowed:{submit:!reviewed,precheck:!reviewed}})
  if(op==='releaseCheck'){
   if(scenario==='error')return json({error:'隔离失败'},502)
   const missing=scenario==='missing',locked=scenario==='direct',pending=scenario==='pending'&&!reviewed
   stamp=at
   return json({version:'V8',checkedAt:stamp,coverEditable:!locked,pending,canConfirm:!missing&&!pending&&!reviewed&&scenario!=='readonly',blockers:missing?['作品封面：未上传或未保存封面','请补齐图标和搜索词后再预检']:reviewed?['当前版本已有审核记录']:[],items:['icon','image','cover','name','summary','searchAlias','searchTag','transfer'].map((kind,i)=>({kind,label:names[i],required:i!==7&&!(locked&&i===2),local:i<3||i===7?true:null,remote:missing&&i===0?null:missing&&[2,6].includes(i)?false:locked&&i===2?null:true,preview:i<3?png[i]:null,reason:locked&&i===2?'已发布，锁定沿用原封面':missing&&i===0?'未核实':missing&&i===2?'未上传或未保存封面':missing&&i===6?'平台未配置':i===7?'已转存，非平台保存凭证':i===1?'平台卡面素材检查通过':'平台已保存'}))})
  }
  if(op==='precheck')return json({version:'V8'})
  if(op==='submit'){
   if(scenario==='unknown')return json({error:'未收到回执'},502)
   await delay(100)
   if(scenario==='direct')return json({pending:true,status:'submitted'})
   const scope='local',work={slug,title},x={version:'V8',candidate:'fixture',st:{loggedIn:true},task:null,review:{inFlight:false,submissions:[]},meta:{title,coverEditable:true,workStatus:'first_publish'},channel:{channel:'confirm_modal',canSubmit:false,canConfirm:true,blocking:[],checks:[{ok:true}]}}
   flow={scope,work,x,at}
   res.setHeader('Set-Cookie','studio='+owner+'; HttpOnly; SameSite=Strict; Path=/')
   return json({pending:true,status:'awaiting_confirmation',continuation:retainConfirmation(scope,slug,work,owner,at,x,fixture)})
  }
  return json({error:'未定义离线接口'},400)
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const origin='http://127.0.0.1:'+server.address().port
 const child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update','--disable-default-apps','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1','--disable-quic','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',windowsHide:true,env:{...process.env,TMP:dir,TEMP:dir,TMPDIR:dir}})
 let ws,cdp
 t.after(async()=>{
  if(ws?.readyState===1&&cdp)await Promise.race([cdp('Browser.close'),delay(700)])
  ws?.close();server.closeAllConnections();server.close()
  if(child.exitCode===null){await Promise.race([once(child,'exit'),delay(1000)]);if(child.exitCode===null)child.kill()}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:150})
 })
 const file=path.join(dir,'DevToolsActivePort')
 const port=await until(()=>fs.existsSync(file)&&Number(fs.readFileSync(file,'utf8').split('\n')[0]),'临时浏览器端口')
 const target=await until(async()=>{const list=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();return list.find(x=>x.type==='page'&&x.url==='about:blank')},'隔离页面')
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(ok=>ws.onopen=ok)
 let serial=0;const pending=new Map()
 cdp=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++serial,{resolve,reject});ws.send(JSON.stringify({method,params,id:serial}))})
 ws.onmessage=({data})=>{
  const r=JSON.parse(data),p=pending.get(r.id)
  if(p){pending.delete(r.id);if(r.error)p.reject(Error(r.error.message));else p.resolve(r.result)}
  if(r.method==='Runtime.exceptionThrown')errors.push(r.params.exceptionDetails.exception?.description||'页面异常')
  if(r.method==='Page.javascriptDialogOpening')cdp('Page.handleJavaScriptDialog',{accept:false})
  if(r.method==='Fetch.requestPaused'){
   const {requestId,request}=r.params,allowed=request.url.startsWith(origin+'/')||/^(data|blob):/.test(request.url)
   if(!allowed)errors.push('已拦截外部请求')
   cdp(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId}:{requestId,errorReason:'BlockedByClient'})
  }
  if(r.method==='Network.requestWillBeSent'&&/^https?:/.test(r.params.request.url)&&!r.params.request.url.startsWith(origin+'/'))errors.push('非回环请求')
 }
 for(const key of ['Page','Runtime','Network'])await cdp(key+'.enable')
 await cdp('Fetch.enable',{patterns:[{urlPattern:'*'}]})
 const ev=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception.description);return r.result.value}
 const sel=s=>'document.querySelector('+JSON.stringify(s)+')'
 const see=s=>until(async()=>{if(errors.length)throw Error(errors[0]);return ev(s)},s)
 let touch=false
 const click=async s=>{
  await see(sel(s)+'?.getClientRects().length&&!'+sel(s)+'.disabled')
  const point=await ev('(()=>{const n='+sel(s)+';if(n.getBoundingClientRect().top<0||n.getBoundingClientRect().bottom>innerHeight-68)n.scrollIntoView({block:"center",behavior:"instant"});const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()')
  if(touch){
   await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
   await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
   // 新标签页会暂停原页的动画帧；跳转用回环落地信号等待，切回后再检查原页。
   if(s!=='.handoff a')await frames()
   return
  }
  for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
 }
 const type=async(s,text)=>{await click(s);await ev(sel(s)+'.select()');await cdp('Input.insertText',{text})}
 const size=(width,height)=>cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600})
 const frames=()=>ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))')
 const shot=async name=>{
  await frames();await delay(180)
  if(shots)fs.writeFileSync(path.join(shots,'public-local-'+name+'.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'),{flag:'wx'})
  assert.equal(await ev("document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('dialog[open]')].every(n=>n.scrollWidth<=n.clientWidth+1)"),true,'页面溢出 '+name)
 }
 png=await ev('('+function(){return Array.from({length:19},(_,i)=>{
  const c=document.createElement('canvas');c.width=i===0?160:i===2?180:400;c.height=i===0?160:i===2?320:250
  const g=c.getContext('2d');g.scale(c.width/200,c.height/200);const hue=[182,201,28,166,31,248,8,201,145,235,80,212,12,57,25,258,340,135,171][i]
  g.fillStyle='hsl('+hue+' 42% 80%)';g.fillRect(0,0,200,200);g.fillStyle='#fff6d2';g.beginPath();g.arc(55+i*49%100,62,30,0,7);g.fill();g.fillStyle='hsl('+(hue+8)+' 32% 51%)';g.beginPath();g.moveTo(0,132);g.lineTo(35+i*31%100,62);g.lineTo(200,180);g.lineTo(200,200);g.lineTo(0,200);g.fill();g.fillStyle='hsl('+(hue+25)+' 40% 30%)';g.beginPath();g.moveTo(0,142);g.quadraticCurveTo(90,210-i*3,200,100);g.lineTo(200,200);g.lineTo(0,200);g.fill();return c.toDataURL()
 })}.toString()+')()')
 const open=async(kind='',mobile=false)=>{
  scenario=kind;reviewed=false;calls.length=0;touch=mobile
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:mobile})
  await size(...(mobile?[390,844]:[1360,900]));const url=origin+'/?test='+serial
  await cdp('Page.navigate',{url});await see('location.href==='+JSON.stringify(url)+" && document.querySelectorAll('.entry').length===16");await frames()
  assert.equal(calls.length,0)
 }
 const release='.dock button:nth-child(3)',submit='.pub-actions .primary',ready=()=>see('!!'+sel('.fact')+'&&'+sel('.publication')+'.getAttribute("aria-busy")==="false"')
 const publish=async()=>{await click(release);await ready()}
 const writes=()=>calls.filter(c=>c.op==='submit')
 const enter=async()=>{await click(submit);await see(sel('#send')+'.open');await frames()}
 try{
  const jumpOnce=async()=>{
   const before=landed,submitted=writes().length
   assert.ok(await ev(sel('.handoff a')+'.href.startsWith('+JSON.stringify(origin+'/api/works/demo0/confirmation/V8/')+')'))
   assert.ok(!await ev('document.body.innerHTML.includes("cli_publish")'))
   assert.equal(await ev(sel('.handoff a')+'.textContent'),'继续在抖音确认')
   await ev(sel('.handoff a')+'.click()');await frames()
   assert.equal(redirects,before);assert.equal(landed,before)
   await click('.handoff a');await until(()=>landed===before+1,'回环拦截确认跳转')
   await cdp('Page.bringToFront');await see('!'+sel('.handoff a'))
   assert.equal(redirects,landed);assert.equal(writes().length,submitted)
  }
  for(const mobile of [false,true]){
   const key=mobile?'mobile':'desktop'
   await open('preview',mobile);await click('.tile');await see(sel('.sheet')+'.open');await click('.sheet .primary')
   await click('[data-mode=qr]');await click('#connect');await see(sel('#screen img')+'?.naturalWidth===160')
   assert.deepEqual(calls.map(c=>c.op),['preview']);await click('#leave')
   await open('missing',mobile);await shot(key+'-library')
   await click('[data-filter=online]');assert.equal(await ev("document.querySelectorAll('.entry').length"),4);await click('[data-filter=all]')
   if(!mobile){
    await ev("const sorting=document.querySelector('.sorter select:nth-child(2)');sorting.value='old';sorting.dispatchEvent(new Event('change'))");assert.equal(await ev(sel('.tile')+'.dataset.slug'),'demo15')
    await ev("sorting.value='recent';sorting.dispatchEvent(new Event('change'))")
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'k',code:'KeyK',modifiers:2,windowsVirtualKeyCode:75});assert.equal(await ev('document.activeElement.id'),'query')
   }
   await type('#query','灯塔');await see("document.querySelectorAll('.entry').length===1");await click('.quick');await ready()
   assert.equal(calls.at(-1).slug,'demo1');assert.ok(await ev(sel(submit)+'.disabled'))
   await see(sel('.blockers')+".textContent.includes('未上传')");await shot(key+'-missing')
   if(mobile){await click('#theme');await shot(key+'-missing-dark');await click('#theme')}
   await click('.dock button:nth-child(2)');await click('.dock button:nth-child(4)');assert.equal(await ev(sel('.picker')+'.value'),'demo1')
   await click('.dock button:first-child');assert.equal(await ev(sel('#query')+'.value'),'灯塔');assert.equal(writes().length,0)
   await open(mobile?'direct':'first',mobile)
   await click('.tile');await see(sel('.sheet')+'.open');await click('.sheet .flow:last-of-type button:last-child');await ready()
   assert.equal(await ev(sel('.picker')+'.value'),'demo0')
   assert.equal(await ev(sel('.pub-body')+".innerText.includes('锁定沿用')"),mobile)
   await shot(key+'-release')
   for(const role of ['icon','image']){
    await click('.thumb.'+role+' button');await see(sel('#zoom')+'.open&&'+sel('#zoom img')+'.naturalWidth>0');await click('#zoom button')
   }
   await click('.thumb.cover button');await see(sel('#zoom')+'.open');await shot(key+'-zoom');await click('#zoom button')
   await click('.pub-head button');await see("document.querySelector('.pub-status').textContent.includes('审核回查')");await ready()
   assert.deepEqual(calls.slice(-3).map(c=>c.op),['refresh','info','releaseCheck'])
   await click('.pub-actions button:first-child');await type('#sign',titles[0]);await click('#accept');await ready()
   assert.equal(calls.filter(x=>x.op==='precheck').length,1);assert.equal(writes().length,0)
   await enter();await type('#sign','不匹配');assert.ok(await ev(sel('#accept')+'.disabled'));await shot(key+'-wrong-name');await click('#abort');assert.equal(writes().length,0)
   await enter();await type('#sign',titles[0]);await shot(key+'-confirm');await click('#accept');await see('!!'+sel('.handoff'));await shot(key+'-handoff')
   assert.equal(writes().length,1);const req=writes()[0]
   assert.equal(req.b.confirmedTitle,titles[0]);assert.equal(req.b.confirmedVersion,'V8');assert.equal(req.b.checkedAt,req.stamp);assert.equal(req.b.revision,'offline-rev');assert.equal(req.b.confirm,titles[0]);assert.ok(await ev(sel(submit)+'.disabled'))
   assert.equal(await ev('!!'+sel('.handoff a')),!mobile)
   if(!mobile){assert.equal(redirects,0);await jumpOnce();await shot(key+'-continued')}
   await click('.handoff button');await see(sel('.pub-status')+".textContent.includes('审核中')");await ready();assert.ok(await ev(sel(submit)+'.disabled'));assert.equal(writes().length,1)
   await shot(key+'-review');assert.deepEqual(errors,[])
   t.diagnostic(key+' · '+(mobile?'触控，锁定封面更新':'鼠标，首发待本人确认')+' · '+calls.map(c=>c.op).join(' → '))
  }
  await open('first',true);await publish();await enter();await type('#sign',titles[0]);await click('#accept');await see('!!'+sel('.handoff a'))
  await shot('mobile-first-handoff');assert.equal(redirects,1);await jumpOnce();await shot('mobile-continued')
  await click('.handoff button');await see(sel('.pub-status')+".textContent.includes('审核中')");await ready();assert.equal(writes().length,1)
  assert.equal(landed,2);assert.equal(redirects,2);t.diagnostic('桌面、触控各一次 303，均在本地截获原始模拟任务；脚本点击未跳转')
  await open('pending',true);await publish();assert.ok(!await ev('!!'+sel('.handoff a')));await shot('mobile-expired');await click('.handoff button');await ready();assert.equal(writes().length,0)
  for(const kind of ['readonly','pending','drift']){await open(kind);await publish();assert.ok(await ev(sel(submit)+'.disabled'))}
  await open('guest',true);await click(release);assert.ok(!await ev('!!'+sel(submit)))
  await open('error');await click(release);await see(sel('.pub-status')+".textContent.includes('未完成')");scenario='';await click('.pub-body button');await ready();await enter();await type('#sign',titles[0]);await ev('performance.now=()=>9999999');await see(sel('#accept')+'.disabled');await click('#abort')
  await open('unknown');await publish();await enter();await type('#sign',titles[0]);await click('#accept');await see('!!'+sel('.handoff'));assert.ok(!await ev('!!'+sel('.handoff a')));assert.deepEqual(errors,[])
 }catch(e){console.log('诊断',errors,await ev('document.body.innerText.slice(0,500)'),calls.slice(-3).map(c=>c.op));throw e}
})
