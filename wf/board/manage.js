'use strict'
const modal=$('details'), panel=$('panel'), approval=$('approval')
const labels={refresh:'核对平台状态',verify:'完整校验',gate:'核验当前阶段',precheck:'发布预检',submit:'提交审核',withdraw:'撤回审核',now:'立即发布',cancel:'取消定时发布',visibility:'修改分发范围',share:'获取线上分享码',metrics:'查询运营数据'}
const stagesText={failed:'已驳回',success:'审核通过',auditing:'审核中',saving:'提交中',withdrawn:'已撤回'}
let selected, detail, section, busy=false
function control(op,caption=labels[op],primary=false) {
  const b=node('button',caption)
  if(primary)b.className='primary'
  b.dataset.op=op
  b.disabled=busy||detail.allowed[op]===false
  b.onclick=()=>{
    if(['refresh','metrics','share'].includes(op)) return perform(op)
    const w=selected.w
    $('intent').textContent=caption
    $('warning').textContent=`《${w.localName}》 ${detail.version||''}。`+({verify:'重新校验会使先前验收失效。',gate:'核对已有测试与验收证据，通过后推进工作流。',precheck:'只预检，不提交。预检和审核期间不要删除原作品。',submit:'将向抖音提交当前版本，不是模拟操作。首次发布请在电脑完成安全确认。',withdraw:'撤回当前在审版本，将停止此次审核。',now:'立即执行平台已有的定时发布任务。',cancel:'取消平台当前的定时发布任务。',visibility:'仅改变兴趣卡分发范围，不修改已有抖音作品的隐私。'}[op]||'')
    $('reason').hidden=op!=='withdraw'
    $('reason').value=$('confirm-title').value=''
    $('proceed').disabled=true
    const check=()=>$('proceed').disabled=$('confirm-title').value!==w.localName || op==='withdraw' && $('reason').value.trim().length<2
    $('confirm-title').oninput=$('reason').oninput=check
    $('proceed').onclick=()=>{approval.close();perform(op,{confirm:$('confirm-title').value,reason:$('reason').value.trim()})}
    approval.showModal()
  }
  return b
}
function metrics(data) {
  if(data.published===false) {panel.append(node('p','该类型暂无发布记录。'));return}
  const group=(title,items,missing)=>{
    panel.append(node('h3',title))
    if(missing||!items?.length) {panel.append(node('p',missing?'暂时无法获取数据':'该时段暂无数据'));return}
    const dl=document.createElement('dl')
    for(const m of items) {
      const v=m.value, value=m.hasData===false||v==null||v===''?'暂无数据':m.unit==='ratio'?`${(+v*100).toFixed(1)}%`:v+(m.unit==='second'?' 秒':'')
      dl.append(node('dt',m.title||m.name),node('dd',value))
    }
    panel.append(dl)
  }
  group('今日实时 · '+(data.todayDate||'北京时间'),data.today,data.todayUnavailable)
  group([data.startDate,data.endDate].filter(Boolean).join(' 至 ')||'近七日',data.empty?[]:data.metrics,data.dailyUnavailable)
}
function drawDetails() {
  const w=selected.w, r=detail?.review||w
  $('review').replaceChildren(node('strong',w.title+' · '+r.status),node('p',`最近成功版本：${r.online||'暂无'} · ${r.checkedAt?time(r.checkedAt):'未核实'}`))
  for(const t of $('tools').children) {
    t.setAttribute('aria-pressed',String(section===t.dataset.tool));t.disabled=busy||!detail
  }
  panel.replaceChildren()
  if(!detail){panel.append(node('p',(library.offline||library.readOnly)?'只读模式，当前为最近一次保存的作品记录。':'读取工作流记录中…'));return}
  const d=detail
  if(section==='metrics') {
    panel.append(control('metrics','查询最新数据',true))
    if(selected.stats) metrics(selected.stats)
    return
  }
  if(section==='review') {
    panel.append(control('refresh','刷新审核与版本',true))
    if(d.allowed.withdraw) panel.append(control('withdraw'))
    if(d.allowed.task) panel.append(control('now'),control('cancel'))
    if(d.allowed.share) panel.append(control('share'))
    if(!d.versions.length) panel.append(node('p','暂无送审记录'))
    for(const v of d.versions) {
      const row=node('section','')
      row.append(node('b',[v.publishVersion,v.codeVersion,stagesText[v.status]||v.status||'状态待查'].filter(Boolean).join(' · ')))
      if(v.at && Number.isFinite(Date.parse(v.at))) row.append(node('p',time(v.at)))
      if(v.status==='failed') row.append(node('p',v.reasons?.join('；')||'平台未提供驳回原因'))
      panel.append(row)
    }
  } else {
    const channel={direct_cli:'更新直发',confirm_modal:'首次发布或重建，需平台确认'}[d.channel]||'等待平台核对'
    panel.append(node('h3',`${d.version||'版本待核实'} · ${d.stage}`),node('p',`${channel} · 封面${d.cover}`))
    if(d.description)panel.append(node('p',d.description))
    panel.append(node('p',`测试验收${d.gates[0]?'已通过':'待核对'} · 发布准备${d.gates[1]?'已通过':'待核对'}`))
    if(d.dirty)panel.append(node('p',`${d.dirty} 处本地修改尚未同步，请先在电脑核对。`))
    if(d.expires) panel.append(node('p','预检有效至 '+time(d.expires)))
    const controls=node('div','');controls.className='row'
    controls.append(control('refresh'),control('verify'),control('gate'),control('precheck'))
    const launch=node('button','进入发布核对');launch.className='primary';launch.disabled=busy
    launch.onclick=()=>{modal.close();if(player.open)leave();deskUI.pick(w,2)}
    panel.append(controls,launch)
    if(d.allowed.visibility) panel.append(control('visibility',d.visibility==='public'?'改为私密分发':'改为公开分发'))
    if(d.blocked.length)panel.append(node('h3','待处理'),...d.blocked.map(s=>node('p',s)))
    else if(!d.allowed.precheck)panel.append(node('p','完成测试验收和发布准备后才能预检。已上线作品需先在电脑开始新一轮迭代。'))
  }
}
async function perform(action,extra={}) {
  if(busy)return
  const c=selected
  busy=true;drawDetails();message('result',action==='info'?'':`${labels[action]}中，请勿重复操作。`)
  let result,error
  try { result=await request(endpoint(c,'manage'),{action,revision:detail?.revision,...extra}) }
  catch(e){error=e.message}
  busy=false
  if(!modal.open||selected!==c)return
  if(!error && action==='metrics') c.stats=result
  else if(!error && action!=='share') {
    detail=result
    for(const w of new Set([c.w,library.items.find(w=>w.slug===c.w.slug)])) if(w) Object.assign(w,detail.review,{version:detail.version,stage:detail.stage})
    render()
  }
  drawDetails()
  if(!error && action==='share') {
    const img=new Image();img.alt='线上分享码';img.src=`data:${'image/png'};base64,${result.image}`
    panel.prepend(node('p',result.kind==='work'?'抖音线上作品':'线上兴趣卡'),img)
  }
  message('result',error||result?.message||'')
}
$('info').onclick=()=>showLocal(current.w,'review')
async function showLocal(work,tool){
  if(busy)return
  selected={w:work};detail=null;section=tool;message('result','')
  modal.showModal();drawDetails()
  if((library.offline||library.readOnly))return
  if(library.mobile) {
    try {const r=await request(endpoint(selected,'review'),{}); Object.assign(selected.w,r); drawDetails();panel.replaceChildren(node('p',r.reason||'局域网模式仅供试玩和查询审核。'))}
    catch(e){message('result',e.message)}
    return
  }
  await perform('info')
  if(tool==='metrics'&&detail&&modal.open)await perform('metrics')
}
modal.oncancel=e=>{if(busy)e.preventDefault()}
modal.querySelector('.close').onclick=()=>{if(!busy)modal.close()}
modal.addEventListener('close',()=>{if(section==='release'&&deskUI.tab()===2&&!player.open)deskUI.show()})
for(const b of $('tools').children)b.onclick=()=>{section=b.dataset.tool;message('result','');drawDetails()}

// 只使用本次回查的证据，不用列表快照放行。
let releaseBusy=false
const uncertain=new Map()
const send=$('send'),zoom=$('zoom')
$('abort').onclick=()=>send.close()
zoom.querySelector('button').onclick=()=>zoom.close()
zoom.onclose=()=>zoom.querySelector('img').removeAttribute('src')
const element=(tag,text,cls)=>{const n=node(tag,text||'');if(cls)n.className=cls;return n}
const actionBtn=(caption,fn,cls='')=>{const n=element('button',caption,cls);n.type='button';n.onclick=fn;return n}
function previewSource(value){
  if(typeof value!=='string')return null
  if(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length<3000000)return value
  if(!/^(?:\.\/|\/)(?:art|card|landing)\/[a-z0-9_-]+(?:\?v=\d+)?$/.test(value))return null
  const u=new URL(value,location.href);return u.origin===location.origin?u.href:null
}
function thumbnail(item,w,compact=false){
  const src=previewSource(item.preview),fallback=!src&&item.kind==='image'&&w.art&&previewSource('./art/'+w.slug)
  const wrap=element('div','','thumb '+item.kind)
  const empty=()=>wrap.replaceChildren(element('span','无预览'))
  if(!src&&!fallback){empty();return wrap}
  const label=item.label+(fallback?' · 作品库缩略图，非平台凭证':' · 本地预览')
  const img=new Image();img.alt=label;img.onerror=empty;img.src=src||fallback
  const b=actionBtn('',()=>{
    $('zoom-name').textContent=label;const full=zoom.querySelector('img');full.src=img.src;full.alt=label;zoom.showModal()
  });b.setAttribute('aria-label','放大'+label);b.append(img);wrap.append(b)
  if(!compact)wrap.append(element('small',fallback?'作品库缩略图':'本地预览'))
  return wrap
}
const fixes={name:'核对工程名和正式作品名，保持一致。',summary:'补齐正式简介，保存后写回平台。',searchAlias:'填写 1–5 个搜索别名并写回。',searchTag:'填写 1–10 个搜索标签并写回。',icon:'转存方形图标，再保存到官方发布资料。',cover:'在工程内完成封面审图和保存，再刷新。',image:'检查卡面背景图地址，转存后同步并重新预检。'}
function evidence(i){
  if(i.kind==='cover'&&!i.required&&i.reason.includes('锁定沿用'))return ['锁定沿用','ok']
  if(i.remote===null)return [i.required?'未核实':'未核实 · 可选','quiet']
  if(i.kind==='transfer')return i.remote?['已转存','ok']:['未上传','quiet']
  if(i.remote===true)return [i.kind==='image'?'平台检查通过':'平台已保存','ok']
  return [['icon','image','cover'].includes(i.kind)?'未上传 / 未保存':'缺失或无效',i.required?'bad':'quiet']
}
function publication({host,w,changed,localCall}){
  const title=w.localName||w.title, key='local:'+w.slug
  const live=()=>host.isConnected
  const writable=()=>!library.mobile&&!library.offline&&!library.readOnly&&library.writes===true
  const api=(op,params={})=>localCall(w,op,params)
  let check,info,loading=false,deadline=0,timer,notice='',revision
  const status=element('div','','pub-status');status.setAttribute('role','status')
  const body=element('div','','pub-body'),buttons=element('div','','pub-actions')
  const reload=actionBtn('刷新核对',()=>read(true)),pre=actionBtn('仅预检',()=>ask(true)),confirm=actionBtn('确认发布',()=>ask(false),'primary')
  const heading=element('div','','pub-head');heading.append(element('h2',title),reload)
  buttons.append(pre,confirm);host.append(heading,status,body,buttons)
  function ready(preflight){
    if(!live()||loading||releaseBusy||!writable()||!check||check.pending!==false||uncertain.has(key)||changed()||editor.querySelector('.picker')?.value!==w.slug)return false
    if(preflight)return !!check.version&&info?.allowed?.precheck===true&&info.version===check.version&&!!revision
    return check.canConfirm===true&&!check.blockers.length&&check.items.every(i=>!i.required||i.remote===true)&&
      /^V\d+$/.test(check.version)&&typeof check.coverEditable==='boolean'&&performance.now()<deadline&&
      (info?.allowed?.submit===true&&info.version===check.version&&!!revision)
  }
  function controls(){
    reload.disabled=loading||releaseBusy;pre.disabled=!ready(true);confirm.disabled=!ready(false)
    host.setAttribute('aria-busy',String(loading||releaseBusy))
    if(!live()){clearInterval(timer);return}
    if(send.open&&send.dataset.work===key)validate()
    if(check&&performance.now()>=deadline&&!loading){
      clearInterval(timer);if(check.canConfirm&&!uncertain.has(key))status.textContent='本次核对已过期，请刷新核对。'
    }
  }
  const editor=host.parentElement
  editor.oninput=editor.onchange=()=>{controls();if(changed())status.textContent='有未保存的资料，请先保存并刷新核对。'}
  function handoff(target,pending,ref,version){
    const section=element('div','','handoff');section.append(element('b',pending?'等待本人在抖音确认':'提交结果待核实'))
    const canOpen=pending&&writable()&&/^[0-9a-f-]{36}$/.test(ref)&&/^V\d+$/.test(version)&&/^[a-z0-9_-]{1,80}$/.test(w.slug)
    if(canOpen){
      const note=element('p','《'+title+'》 · '+version+' 尚未送审。请在 10 分钟内本人打开一次，在官方页面完成安全验证，再回到这里查审核记录。')
      const a=element('a','继续在抖音确认')
      a.href='./api/works/'+w.slug+'/confirmation/'+version+'/'+ref
      a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer'
      a.onclick=e=>{
        if(!e.isTrusted||!live()||changed()||loading||releaseBusy||!writable()||editor.querySelector('.picker')?.value!==w.slug){e.preventDefault();return}
        setTimeout(()=>{a.remove();note.textContent='请在新页面核对原任务。若页面未打开或提示失效，请回查审核记录，勿重新提交。'},0)
      }
      section.append(note,a)
    }else section.append(element('p',pending?'原确认入口已使用、过期或当前浏览器无法恢复。请回查原任务，不要重新送审。':'暂勿重发。请核对原版本的审核记录，确认是否已受理。'))
    section.append(actionBtn('回查审核记录',()=>read(true)));target.prepend(section)
  }
  function draw(){
    const c=check,head=element('div','','pub-summary')
    head.append(element('strong',c.version||'版本未核实'),element('span',c.coverEditable===true?'首次或重建 · 需本人确认':c.coverEditable===false?'封面锁定 · 核实更新资格':'通道未核实'),element('small','核对于 '+time(c.checkedAt)))
    body.replaceChildren(head)
    const media=element('div','','media'),list=element('div','','facts')
    const values={name:title,summary:info?.description,searchAlias:info?.aliases?.join('、'),searchTag:info?.tags?.join('、')}
    for(const i of c.items){
      const picture=['icon','image','cover'].includes(i.kind),row=element('div','',picture?'media-row':'fact')
      if(picture)row.append(thumbnail(i,w))
      const text=element('div','','evidence'),[state,tone]=evidence(i)
      const caption=element('div','','caption');caption.append(element('b',i.label+(i.required?'':' · 可选')),element('span',state,tone));text.append(caption)
      if(!picture&&values[i.kind])text.append(element('p',values[i.kind]))
      else if(!picture&&i.kind!=='transfer')text.append(element('p','接口未提供原文'))
      if(i.kind==='transfer'||picture)text.append(element('small',i.local===true?'本地可用':i.local===false?'本地无文件':'本地未核实'))
      if(i.reason&&i.reason!==state&&!['平台已保存','平台卡面素材检查通过','已发布，锁定沿用原封面'].includes(i.reason))text.append(element('small',i.reason))
      if(i.required&&i.remote!==true)text.append(element('small',i.remote===null?'请刷新并核实官方配置。':fixes[i.kind]||'请核对官方资料。','bad'))
      row.append(text);(picture?media:list).append(row)
    }
    body.append(media,element('p','本地预览和转存记录不代表平台已保存。资料文本取自工作流记录，最新状态以核对结果为准。','legend'),list)
    const errors=[...c.blockers]
    if(!writable())errors.unshift('当前不可提交，请核实写权限、授权和工程拉取状态。')
    if(info?.version!==c.version)errors.unshift('本地记录与平台版本不同，请刷新核对。')
    if(errors.length){const ul=element('ul','','blockers');for(const problem of new Set(errors))ul.append(element('li',problem));body.append(ul)}
    status.textContent=notice||(errors.length?'发布前还有待处理项':'已核对发布资料，请在两分钟内确认。')
    const prior=uncertain.get(key)
    if(prior||c.pending)handoff(body,prior?.manual===true||c.awaitingConfirmation===true,c.continuation,c.version)
  }
  async function read(reconcile=false){
    if(loading||releaseBusy||!live()||send.open)return
    clearInterval(timer);check=null;loading=true;controls();status.textContent='正在核对官方资料与发布版本…';body.replaceChildren()
    try{
      if(reconcile){
        const r=await api('refresh');notice='审核回查：'+(r.review?.status||'暂无记录')
      }
      if(!live())return
      info=await api('info');revision=info.revision
      if(info.review?.status==='审核中')notice='审核中，请勿重复提交。'
      if(!live())return
      const start=performance.now(),result=await api('releaseCheck')
      if(!live())return
      if(!Array.isArray(result?.items)||!['icon','cover','image','name','summary','searchTag','searchAlias'].every(kind=>result.items.some(i=>i.kind===kind&&typeof i.required==='boolean'&&[null,true,false].includes(i.remote)))||!Array.isArray(result?.blockers)||!Number.isFinite(Date.parse(result.checkedAt)))throw Error('检查结果不完整')
      check=result;deadline=start+Math.max(0,Math.min(120000,Date.parse(result.checkedAt)+120000-Date.now()))
      const prior=uncertain.get(key)
      if(reconcile&&prior&&!check.pending&&check.version===prior.version&&check.blockers.some(v=>/在审|已提交|审核记录|已登记/.test(v))){
        uncertain.delete(key);notice=notice||'已回查，请核对原版本审核记录。'
      }
      draw();notice='';timer=setInterval(controls,1000)
    }catch(e){
      check=null;status.textContent=e.status===403?'当前无权核对，请检查权限。':'核对未完成，不能提交。请检查连接并重试。'
      if(uncertain.has(key))handoff(body,uncertain.get(key).manual)
      body.append(actionBtn('重试',()=>read(reconcile)))
    }finally{loading=false;controls()}
  }
  let only=false,boundCheck
  function validate(){
    const remaining=Math.ceil((deadline-performance.now())/1000)
    $('clock').textContent=only?'预检不会提交审核。':remaining>0?'核对有效期还剩 '+remaining+' 秒':'核对已过期，请取消并刷新。'
    $('accept').disabled=boundCheck!==check||!ready(only)||$('sign').value!==title
  }
  async function ask(preflight){
    if(!ready(preflight)||send.open)return
    only=preflight;boundCheck=check
    const fields={confirmedVersion:check.version,confirmedTitle:title,checkedAt:check.checkedAt}
    if(!ready(only)||boundCheck!==check)return
    send.dataset.work=key
    $('send-title').textContent=only?'确认仅预检':'确认发布'
    $('target').textContent='《'+title+'》 · '+(check.version||'待核实版本')
    $('proof').replaceChildren(...check.items.filter(i=>['icon','image','cover'].includes(i.kind)).map(i=>{const box=thumbnail(i,w,true);const cell=element('div','','proof-cell');cell.append(box,element('b',i.label),element('small',evidence(i)[0]));return cell}))
    $('impact').textContent='图片仅供本地核对。'+(only?'开始预检，可能同步沙箱依赖变更，不会送审。':check.coverEditable?'将创建官方确认任务。需本人在抖音完成安全验证后才会送审，请勿重复提交。':'将直接向抖音提交此版本审核，沿用已发布封面。审核期间请勿删除作品。')
    $('accept').textContent=only?'开始预检':check.coverEditable?'创建确认任务':'确认送审'
    $('sign').value='';$('sign').placeholder=title;$('sign').oninput=validate
    $('accept').onclick=async()=>{
      validate();if($('accept').disabled||!send.open)return
      const typed=$('sign').value
      send.close();releaseBusy=true;controls();status.textContent=only?'正在预检，请勿重复操作…':'正在提交，请勿重复操作…'
      try{
        const r=only?await api('precheck',{confirm:typed,revision}):await api('submit',{revision,confirm:typed,...fields})
        if(!only){
          const manual=r.status==='awaiting_confirmation'
          uncertain.set(key,{manual,version:fields.confirmedVersion})
          status.textContent=manual?'确认任务已创建，尚未送审。':'已发起提交，请回查审核记录。'
          handoff(body,manual,r.continuation,fields.confirmedVersion);check=null;host.scrollIntoView({block:'start'})
        }else{notice='预检已完成，正在重新核对。'}
      }catch(e){
        check=null
        if(!only&&(![400,403,409].includes(e.status)||/结果|重发|待核实|提交未确认/.test(e.message))){
          uncertain.set(key,{manual:false,version:fields.confirmedVersion});handoff(body,false)
        }
        status.textContent=e.status===403?'没有写权限。':only?'预检未通过，请核查工作流和平台规则。':'结果未确认或版本已变更，先回查原记录，勿重复提交。'
      }finally{releaseBusy=false;controls()}
      if(only&&check)await read()
    }
    validate();send.showModal();$('sign').focus()
  }
  read()
}
