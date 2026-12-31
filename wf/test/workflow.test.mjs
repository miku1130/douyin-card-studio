import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {day,init,inside,root,stage,stages,write} from '../core/state.mjs'
import {route,runner} from '../core/routes.mjs'
import {matches,repair,snapshot} from '../core/remote.mjs'
import {candidate} from '../tools/evidence.mjs'
import {canSubmit} from '../core/gate.mjs'
import {performAction,ensureRelease} from '../core/actions.mjs'
import {clean} from '../core/receipt.mjs'
import {admission,parameters} from '../adapters/douyin-card/index.mjs'
import {normalize} from '../adapters/douyin-card/normalize.mjs'
import * as template from '../adapters/_template/index.mjs'
import {next} from '../core/next.mjs'

const parent=inside(root,'.tmp')
fs.mkdirSync(parent,{recursive:true})
const temp=fs.mkdtempSync(path.join(parent,'wf-test-'))
after(()=>{
  assert.equal(path.dirname(fs.realpathSync(temp)),fs.realpathSync(parent))
  assert.ok(path.basename(temp).startsWith('wf-test-'))
  fs.rmSync(temp,{recursive:true,force:true})
})
fs.cpSync(fileURLToPath(new URL('../',import.meta.url)),path.join(temp,'wf'),{recursive:true,filter:f=>!f.includes('node_modules') && !f.endsWith('config.local.json')})

const run=(...args)=>{
  const r=spawnSync(process.execPath,['wf/wf.mjs',...args,'--json'],{cwd:temp,encoding:'utf8',env:{...process.env,CI:'true',PATH:temp}})
  assert.ok(r.stdout,r.stderr)
  return JSON.parse(r.stdout)
}
test('空工作区可列出作品、扫描、生成静态看板，不需要账号或工程',()=>{
  assert.deepEqual(run('list','--offline'),[])
  assert.deepEqual(run('doctor','--offline'),{works:[],pool:[],errors:[]})
  assert.deepEqual(run('board','--offline'),{file:'works/board.html',works:0,online:0,pool:0})
  assert.match(fs.readFileSync(path.join(temp,'works','board.html'),'utf8'),/<svg/)
  assert.equal(fs.existsSync(path.join(temp,'douyin')),false)
})
test('全局、作品、阶段与临时指派相互隔离',()=>{
  const global={default:{agent:'gpt',model:'production'},stages:{S0:{agent:'claude',model:'opening'}}}
  const w={routing:{stages:{S3:{agent:'gpt',model:'build'}}}}
  assert.equal(route(w,0,{},global).agent,'claude')
  assert.equal(route(w,3,{},global).model,'build')
  assert.equal(route(w,4,{},global).model,'production')
  assert.deepEqual(route(w,3,{agent:'claude'},global),{agent:'claude',model:null})
  assert.equal(runner(route(w,0,{},global)).binary,'claude')
  assert.ok(runner(route(w,3,{},global)).args.includes('build'))
  // 委派一律走 Claude Code 子智能体，分工标签不再决定客户端
  assert.equal(runner({agent:'gpt'},0).binary,'claude')
  assert.equal(runner({agent:'gpt'},3).subagent,'wf-stage')
  assert.ok(runner({agent:'gpt'},3).args.join(' ').includes('Write'))
  assert.ok(!runner({agent:'claude'},0).args.join(' ').includes('Write'))
  assert.ok(runner({agent:'claude'},3).args.join(' ').includes('Write'))
  assert.equal(route({routing:{stages:{S3:{agent:'gpt',model:null}}}},3,{},global).model,null)
  assert.throws(()=>route(w,0,{agent:'bad;command'},global))
})
test('独立工作区：选题、导出、导入、门禁与切换执行者',()=>{
  const defaults=path.join(temp,'wf','config.json'),initial=fs.readFileSync(defaults,'utf8')
  run('config','--stage','s0','--agent','claude','--model','default')
  run('config','--stage','s1','--agent','gpt','--model','default')
  assert.equal(fs.readFileSync(defaults,'utf8'),initial)
  assert.ok(fs.existsSync(path.join(temp,'wf','config.local.json')))
  const x=run('new','测试点击','--slug','trial')
  assert.equal(x.executor.agent,'claude')
  assert.equal(run('next').slug,'trial')
  assert.equal(run('gate','s0').pass,false)
  const draft=run('run','s0','--export')
  assert.ok(fs.existsSync(path.join(temp,draft.file)))
  run('config','trial','--stage','s1','--agent','claude','--model','alternate')
  assert.equal(run('run','s1','--agent','gpt').executor.model,null)
  assert.equal(run('run','s1').executor.model,'alternate')
  run('config','trial','--stage','s1','--reset')
  const file=path.join(temp,'input.json')
  const items=admission('测试点击').map(({category})=>({category,result:'不涉及',basis:'固定题库单机点击'}))
  const brief={form:'定位',hooks:['点击后蓝格亮起'],origin:{offline:null,promptDoc:null},admission:{items,verdict:'通过',ugcBoundary:'封闭题库'},input:'tap',assertions:['一','二','三','四','五'],card:'试玩',landing:'全关',excluded:'留言',compliance:'原创',assets:'图标',difference:'位置感知',metaCandidates:{title:'测试点击',prefix:'测试',suffix:'点击',aliases:['别名'],tags:['位置'],icon:'蓝格',cover:'一个按钮',summary:'点击指定位置'}}
  write(file,{...brief,assertions:[]})
  assert.equal(run('brief','trial','--file','input.json').ok,false)
  write(file,{...brief,landing:'上传自定义文字给别人看'})
  assert.equal(run('brief','trial','--file','input.json').ok,false)
  write(file,brief)
  assert.equal(run('brief','trial','--file','input.json').executor.agent,'claude')
  assert.equal(run('gate','s0').currentStage,stages[1])
  const step=run('next')
  assert.equal(step.required,'create');assert.equal(step.owner,'gpt');assert.equal(step.executor.agent,'gpt')
  assert.ok(!('needsApproval' in step) && !('approvalCommand' in step))
  assert.match(run('run','s1').prompt,/封闭题库/)
  assert.equal(run('approve','trial','--note','x').ok,false)
  assert.equal(run('revoke','trial').ok,false)
  assert.equal(run('run','s0','trial','--dispatch','--parallel','--offline').ok,false)
  assert.equal(run('push','trial').ok,false)
  assert.equal(run('gate','s5').ok,false)
  assert.equal(run('back','s0','trial','--reason','核实依据').stage,stages[0])
  assert.equal(run('status','trial').authorizations,undefined)
})
// 用临时工作区自己的归档、事件和锁，避免读写真实账本。
async function deniedCreate(slug,upgrade=false) {
  const core=name=>import(pathToFileURL(path.join(temp,'wf','core',`${name}.mjs`)))
  const {save,workFile,locked,load}=await core('state'), {archive}=await core('receipt'), {performAction:act}=await core('actions')
  const w=init(slug,'额度拒绝','douyin-card',1), svc={api:{discover:()=>[]}}
  w.creating=true; w.gates.S0={pass:true}
  save(w,'create','已请求立项')
  if(upgrade) archive(w,'upgradeCheck',{ok:true,data:{updateAvailable:false}})
  const error={code:'CARD_CREATE_NOT_ALLOWED',message:'项目数已达上限（9个），系统正在为您提额中（20个）'}
  const {ref:file,...receipt}=archive(w,'project.createBlank',{ok:false,error})
  save(w,'error',`create：${error.code}`)
  const recover=(options={},work=w)=>act(work,'reconcile-create',{file,count:'12',...options},svc)
  return {w,svc,act,file,receipt,recover,log:workFile(w,'events.jsonl'),locked,load}
}
test('创建核实只接受本作品最后一次明确的额度拒绝，不能用旧回执解除后续请求',async()=>{
  const {w,file,receipt,recover,log}=await deniedCreate('denied')
  const {error}=receipt, original=fs.readFileSync(log,'utf8'), events=original.trim().split('\n').map(line=>JSON.parse(line))
  for(const patch of [{ok:true},{error:{code:'HTTP_ERROR'}},{error:{...error,message:'无创建权限'}},
    {data:{projectId:'card_123_ext'}},{error:{...error,resume:true}},{error:{...error,hint:'--resume'}},
    {error:{...error,message:error.message+' card_123_ext'}},{at:'2020-01-01'}]) {
    write(path.join(temp,file),{...receipt,...patch})
    await assert.rejects(()=>recover(),{code:'INVALID_INPUT'})
  }
  write(path.join(temp,file),receipt)
  await assert.rejects(()=>recover({file:'works/other/receipts/denied.json'}))
  await assert.rejects(()=>recover({project:'card_123_ext'}))
  for(const count of [undefined,'9','8','12.5','1e2','9007199254740992']) await assert.rejects(()=>recover({count}),/--count/)
  for(const changed of [events.slice(1),[...events,events[0]],[...events,{...events[1],ref:'other'}],
    [{...events[0],ts:'2099-01-01'},...events.slice(1)],[events[0],{...events[1],summary:'project.createBlank：成功'}]]) {
    write(log,changed.map(e=>JSON.stringify(e)).join('\n')+'\n')
    await assert.rejects(()=>recover(),/末次建卡请求/)
  }
  assert.equal(w.creating,true)
  write(log,original)
  await recover();assert.equal(w.creating,false)
  fs.appendFileSync(log,JSON.stringify(events[0])+'\n');w.creating=true
  await assert.rejects(()=>recover());assert.equal(w.creating,true)
})
test('建卡锁不因已有绑定、其他阶段、失效准入或待核实任务而解除',async()=>{
  const {w,recover,act,svc}=await deniedCreate('blocked')
  for(const patch of [{projectId:'card_123_ext'},{projectDir:'douyin/blocked'},{conversationId:'existing'},
    {stage:stages[2]},{creating:false},{gates:{S0:{pass:true,invalidatedAt:w.stageEnteredAt}}},
    {release:{...w.release,pending:{status:'unknown'}}},{lastReceipt:{...w.lastReceipt,ok:true}}]) {
    await assert.rejects(()=>recover({},{...w,...patch}),{code:'INVALID_INPUT'})
  }
  await assert.rejects(()=>act(w,'create',{},svc),/创建结果不明/)
  svc.api.discover=()=>[{slug:w.slug}]
  await assert.rejects(()=>recover(),/绑定/)
  assert.equal(w.creating,true)
})
test('临时工作区核实额度沿用作品锁、持久化和 next，不重复恢复或调用建卡',async()=>{
  const {w,file,log,locked,load}=await deniedCreate('quota',true)
  const attempt=()=>run('reconcile-create',w.slug,'--file',file,'--count','12')
  await locked(w.slug,()=>assert.match(attempt().error.message,/尚未结束/))
  assert.equal(load(w.slug).creating,true)
  const result=attempt(), saved=load(w.slug)
  assert.equal(result.limit,9);assert.equal(result.count,12);assert.equal(result.ref,file)
  assert.equal(saved.creating,false);assert.equal(saved.projectId,null);assert.equal(saved.stage,stages[1])
  assert.deepEqual(saved.lastReceipt,w.lastReceipt);assert.deepEqual(saved.gates,w.gates)
  assert.deepEqual(saved.next.argv,['create',w.slug,'--json'])
  const audit=JSON.parse(fs.readFileSync(log,'utf8').trim().split('\n').at(-1))
  assert.equal(audit.type,'reconcile-create');assert.equal(audit.ref,file);assert.match(audit.summary,/9.*12/)
  assert.equal(attempt().ok,false)
})
test('缺失工程和阶段证据时，工作流拒绝写动作',async()=>{
  const w=init('a','A','test')
  const svc={api:{inspect:()=>({bound:true,fingerprint:'local'}),discover:()=>[]}}
  for(const cmd of ['push','submit','transfer','preview','precheck','now','share','visibility','withdraw','create','pull','browser.open','cover.save']) {
    const err=await performAction(w,cmd,{},svc).catch(e=>e)
    assert.ok(err instanceof Error && err.code!=='AUTH_REQUIRED' && err.code!=='HUMAN_ONLY',cmd)
  }
})
test('模板适配器仅提供接口，替身使用标准字段',()=>{
  assert.throws(()=>template.execute(),/NotImplemented/)
  const fake={...template,inspect:()=>({bound:true,name:'纸影寻灯',faceTitle:'纸影寻灯',music:true,musicHash:'sound',fingerprint:'local'})}
  const w=init('foo','纸影寻灯','test',6),local=fake.inspect()
  w.projectId='independent';w.musicReview={hash:'sound',note:'已核对'}
  const r=w.release={checkedOn:day(),targetCodeVersion:'B7',commitId:'x',inFlight:false,task:null,submissions:[],
    status:{projectId:w.projectId,loggedIn:true,sandboxOnline:true,changed:[],deleted:[],conflicts:[],pendingCommit:false},
    meta:{fingerprint:'config',title:'纸影寻灯',summary:'测试',icon:true,aliases:['测试'],tags:['测试'],visibility:'public',workStatus:'first_publish',association:'first_publish',coverEditable:true,cover:true},
    channel:{channel:'direct_cli',canSubmit:true,canConfirm:false,otherBlocks:[],blocking:[],precheck:{directEligible:true,commitId:'x',pendingCloudRules:[]}}}
  const fp=snapshot(r)
  w.gates.S4=w.gates.S5={pass:true,candidate:candidate(w,local),fingerprint:fp}
  r.precheckReceipt={fingerprint:fp,scriptPassed:true,directEligible:true,codeVersion:'B7',commitId:'x',pendingCloudRules:[],validUntil:new Date(Date.now()+100000).toISOString()}
  ensureRelease(w,local,true)
  r.meta.title='示例作品'
  assert.throws(()=>ensureRelease(w,{...local,name:r.meta.title,faceTitle:r.meta.title},true),{code:'BLOCKED'})
  r.meta.title=local.name
  r.precheckReceipt.pendingCloudRules.push('database')
  assert.throws(()=>ensureRelease(w,local,true),{code:'PENDING_CLOUD'})
  r.meta.fingerprint='drift'
  assert.throws(()=>ensureRelease(w,local,true),{code:'DRIFT'})
  r.pending={status:'awaiting_confirmation'}
  assert.match(next(w).action,/尚未送审/)
  assert.ok(!canSubmit({...r.channel,canConfirm:true}))
  assert.ok(matches({commitId:'x'},r));assert.ok(!matches({codeVersion:'B7',commitId:'y'},r))
})
test('回执不落凭据、签名地址和确认信息，审核原因去重',()=>{
  const evil='https://example.invalid/a?signature=SENSITIVE'
  const v={codeVersion:'V1',failReason:JSON.stringify({reject_reason_list:[{reject_tip:'内容不符'}],externalizing_images:[evil]}),audit:{scenes:[{reasons:['内容不符'],media:[evil]}]}}
  const r=normalize('review.status',{projectId:'p',versions:[v],inFlight:false,onlineIssue:null,share:{link:evil}})
  assert.deepEqual(r.data.submissions[0].reasons,['内容不符'])
  const p=normalize('precheck',{precheckReceipt:{raw:evil,token:evil,directEligible:true,commitId:'x'}})
  const s=normalize('submit',{userMessage:evil,status:'awaiting_confirmation',confirmId:'c1',confirmUrl:evil})
  assert.ok(!JSON.stringify(clean([r.data,p.data,s.data,{userMessage:evil,secret:evil,note:evil}])).includes('SENSITIVE'))
  assert.equal(s.privateOutput.confirmUrl,evil)
  assert.equal(s.privateOutput.confirmId,'c1')
  assert.equal(normalize('project.status',{}).ok,false)
  assert.equal(repair('涉及UGC'),0)
})
test('资料变更和过期回执不推荐提交，审核期间不重复送审',()=>{
  const w=init('delta','纸影寻灯','test',6)
  const r=w.release
  r.targetCodeVersion='V4';r.commitId='x'
  r.channel={channel:'direct_cli',canSubmit:true,canConfirm:false,blocking:[],otherBlocks:[],precheck:{commitId:'x',directEligible:true,pendingCloudRules:[]}}
  w.gates.S5={pass:true,fingerprint:snapshot(r)}
  r.precheckReceipt={validUntil:'2000-01-01',directEligible:true}
  assert.equal(next(w).argv[0],'precheck')
  r.commitId='y'
  assert.notEqual(next(w).argv[0],'submit')
  r.inFlight=true
  assert.equal(next(w).argv[0],'refresh')
})
test('预检只保留白名单，未知云规则结构不能通过',()=>{
  const result=normalize('precheck',{precheckReceipt:{scriptPassed:true,pendingCloudRules:[{key:'review',token:'hidden'}]}})
  assert.ok(result.data.precheck.pendingCloudRules.length)
  assert.doesNotMatch(JSON.stringify(result),/hidden/)
})
test('参数不交给 shell，禁止路径逃逸、任意阶段与跳过检查',()=>{
  assert.throws(()=>inside(root,'../outside'));assert.throws(()=>stage('s9'))
  const args=parameters('submit',{}, {version:'V1',skip:true})
  assert.deepEqual(args,['publish','submit','--code-version','V1','--json'])
  assert.throws(()=>parameters('project.rename',{}, {name:'--skip-check'}))
})
test('从已交付的开题和工程重新扫描不虚构过门记录',()=>{
  const dir=path.join(temp,'douyin','archive','.dycard')
  fs.mkdirSync(dir,{recursive:true})
  write(path.join(dir,'project.json'),{projectName:'纸影寻灯',projectId:'card_123_ext',conversationId:'test'})
  const work=path.join(temp,'works','archive')
  write(path.join(work,'brief.json'),{input:'press'})
  write(path.join(work,'brief.md'),'纸影寻灯')
  assert.equal(run('doctor','--offline').works.length,1)
  const w=run('status','archive','--offline')
  assert.equal(w.brief.input,'press')
  assert.deepEqual(w.gates,{})
  assert.equal(w.next.argv[0],'refresh')
})
