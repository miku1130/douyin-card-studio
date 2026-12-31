'use strict'
const $=id=>document.getElementById(id)
const player=$('player'), screenArea=$('screen'), connect=$('connect')
const time=ts=>new Date(ts).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'})
const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
function message(id,text) { $(id).hidden=!text; $(id).textContent=text||'' }
async function request(url,data,keepalive=false) {
  const res=await fetch('.'+url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),keepalive}:{}).catch(()=>null)
  if(res && !res.headers.get('content-type')?.includes('application/json')) throw new Error('服务器暂不可用，未确认结果。请重新连接后核对，勿重复提交。')
  if(!res) throw new Error('无法连接工作台，请检查网络')
  const result=await res.json()
  if(!res.ok && !result.pair) throw Object.assign(new Error(result.error||'请求未完成'),{status:res.status})
  if(result.pair && url!=='/api/works') throw new Error('手机连接已失效，请刷新后重新配对')
  return result
}
let deskUI,library, filter='all', current
function render() {
  const gallery=$('gallery'), query=$('query').value.toLowerCase().trim()
  gallery.replaceChildren()
  for(const b of $('filters').children) b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
  for(const w of library.items) {
    if(filter!=='all' && !(filter==='online'?w.online||category(w)==='已发布':w[filter]) || !`${w.slug} ${w.title} ${w.localName}`.toLowerCase().normalize('NFKC').replace(/\s/g,'').includes(query.normalize('NFKC').replace(/\s/g,''))) continue
    if(deskUI && deskUI.states.value!=='全部状态' && category(w)!==deskUI.states.value) continue
    const tile=$('tile').content.firstElementChild.cloneNode(true), art=tile.querySelector('.art')
    const local=w.h5 && filter!=='linked'
    tile.dataset.slug=w.slug
    tile.querySelector('strong').textContent=w.title
    tile.querySelector('.meta').textContent=w.linked?[w.version,w.status].filter(Boolean).join(' · '):w.stage
    tile.querySelector('use').setAttribute('href',local?'#play':'#cloud')
    tile.querySelector('.launch span').textContent=local?'试玩':w.linked?((library.offline||library.readOnly)?'截图':'沙箱'):'详情'
    if(!w.linked && !w.h5) tile.querySelector('.launch').hidden=true
    if(w.art) {
      const img=new Image(); img.loading='lazy'; img.alt=''; img.src=`./art/${w.slug}?v=${w.art}`
      img.onerror=()=>art.textContent=w.title[0]
      art.append(img)
    } else art.textContent=w.title[0]
    tile.onclick=()=>openWork(w,local?'h5':w.linked?'card':'local')
    if(deskUI){
      tile.onclick=()=>deskUI.details(w)
      tile.querySelector('.meta').textContent=[w.version,category(w)].filter(Boolean).join(' · ')
      tile.querySelector('.launch span').textContent='详情 ›'
      tile.querySelector('.launch').hidden=false
      const group=node('div','');group.className='entry';group.append(tile)
      if(w.linked&&!library.mobile){const publish=node('button','发布');publish.className='quick';publish.setAttribute('aria-label',w.title+' · 发布');publish.onclick=()=>deskUI.pick(w,2);group.append(publish)}
      gallery.append(group)
    }else gallery.append(tile)
  }
  $('empty').hidden=gallery.childElementCount>0
  $('count').textContent=gallery.childElementCount+' 部'
  $('empty').querySelector('h2').textContent=library.items.length?'没有匹配的作品':'作品库暂无作品'
  $('clear').textContent=library.items.length?'清除筛选':'重新读取'
}
function category(w){return !w.linked?'草稿':w.category||(['审核中','已驳回','已发布','未核实'].includes(w.status)?w.status:w.online?'已发布':w.linked?'开发中':'草稿')}
function update(data) {
  library=data
  $('source').textContent=data.syncedAt?`抖音 ${data.total} 个作品 · ${time(data.syncedAt)} 同步`:`本地记录 · ${data.items.length} 个作品`
  $('share').hidden=data.mobile
  $('sync').hidden=data.mobile
  if(data.offline) {
    $('source').textContent='服务暂不可用 · '+time(data.syncedAt)+' 快照'
    $('sync').lastChild.textContent='重新连接'
  } else $('sync').lastChild.textContent='同步抖音'
  message('notice',data.unlinked?.length?'尚未绑定本地工程：'+data.unlinked.join('、'):'')
  if(!deskUI){deskUI=mountStudio();deskUI.show()}
  else deskUI.refresh()
}
async function sync() {
  if(!library)return init()
  if(deskUI&&!deskUI.canSync())return
  $('sync').disabled=true
  try { update(await request(library?.offline?'/api/works':'/api/sync',library?.offline?undefined:{})) }
  catch(e) { if(deskUI?.tab())alert('同步失败，已保留当前作品。');message('notice',`${e.message}，保留上次读取的作品。`) }
  finally { $('sync').disabled=false }
}
async function init() {
  try {
    const data=await request('/api/works')
    if(data.pair) {
      if(!$('pair').open) $('pair').showModal()
      const r=await request('/api/pair',{})
      $('pair-text').textContent='请在电脑的「手机访问」窗口确认此配对编号。'
      $('number').textContent=r.number
      setTimeout(init,2200)
      return
    }
    $('pair').close()
    update(data)
    $('sync').disabled=false
  } catch(e) {
    if($('pair').open) $('pair-text').textContent=e.message
    else { $('source').textContent='加载失败'; message('notice',e.message); $('sync').disabled=false;$('sync').lastChild.textContent='重试' }
  }
}
$('pair').oncancel=e=>e.preventDefault()
$('sync').onclick=sync
$('query').oninput=()=>{if(library)render()}
for(const b of $('filters').children) b.onclick=()=>{filter=b.dataset.filter;if(library)render()}

const endpoint=(c,act)=>`/api/works/${c.w.slug}/${act}`
function release() {
  const c=current
  current=null
  if(c?.started) request(endpoint(c,'close'),{view:c.view},true).catch(()=>{})
  screenArea.replaceChildren()
}
function leave() {
  release()
  player.close()
  if(history.state?.work) history.back()
}
$('leave').onclick=leave
player.oncancel=e=>{e.preventDefault();leave()}
window.addEventListener('popstate',()=>{if(player.open){release();player.close()}})
window.addEventListener('pagehide',()=>{if(player.open){release();player.close()}})
function openWork(w,mode) {
  if(!player.open) { history.pushState({work:w.slug},''); player.showModal() }
  release()
  const c=current={w,mode,view:Array.from(crypto.getRandomValues(new Uint32Array(3)),x=>x.toString(16)).join('-')}
  player.dataset.mode=mode
  $('name').textContent=w.title
  $('info').hidden=!w.linked||library.readOnly===true
  $('restart').hidden=mode!=='h5'
  for(const b of $('modes').children) {
    const key=b.dataset.mode
    b.hidden=key==='h5'?!w.h5:!w.linked || key==='qr' && (library.mobile || (library.offline||library.readOnly))
    b.setAttribute('aria-pressed',String(mode===key))
  }
  $('description').replaceChildren(node('div',`工作流 · ${w.stage}`),node('div',`本地候选 · ${w.version||'暂无'}`),node('div',`审核记录 · ${w.status}${w.checkedAt?' · '+time(w.checkedAt):''}`))
  message('feedback','')
  screenArea.classList.remove('busy')
  connect.hidden=(library.offline||library.readOnly)||mode==='h5'||mode==='local'
  connect.disabled=false
  deskUI?.setup(w,mode)
  if(mode==='h5') {
    $('hint').textContent='独立 H5 原型，进度仅保留在本次试玩中。切换到抖音卡面或落地页可核对平台版本。'
    const frame=node('iframe',''); frame.title=w.title+' H5 原型'; frame.sandbox='allow-scripts';frame.src='./play/'+w.slug
    screenArea.append(frame)
  } else if(mode==='local') {
    $('hint').textContent='当前只在本地建账。'
    screenArea.append(node('p','尚未绑定抖音工程或添加独立 H5 原型。'))
  } else if(mode==='qr') {
    $('hint').textContent='用抖音扫码测试真机手势、音效和跳转。只预览已同步版本，不上传、不发布。'
    connect.textContent='生成真机码'
    screenArea.append(node('p','仅限本人扫码调试，请勿转发'))
  } else {
    $('hint').textContent='连接后可点按沙箱画面，逐次返回截图。'
    connect.textContent='连接沙箱'
    screenArea.append(node('p','读取最近的截图…'))
    historyShot(c)
  }
}
async function historyShot(c) {
  try {
    const r=await fetch(`./${c.mode}/${c.w.slug}`)
    if(!r.ok||r.status===204) throw new Error()
    const blob=await r.blob()
    if(current!==c||c.started) return
    const img=new Image();img.alt='历史截图';img.src=URL.createObjectURL(blob)
    img.onload=img.onerror=()=>URL.revokeObjectURL(img.src)
    screenArea.replaceChildren(img)
    $('hint').textContent=`历史截图 · ${time(r.headers.get('Last-Modified'))}${(library.offline||!c.w.pulled&&library.readOnly)?' · 只读':'，连接后可点按。'}`
  } catch {
    if(current===c&&!c.started) screenArea.replaceChildren(node('p',connect.hidden?'暂无历史截图':'暂无截图，请连接抖音沙箱'))
  }
}
async function action(c,op,extra={}) {
  if(c!==current || c.busy) return
  const qr=op==='preview'
  c.started=!qr
  c.busy=connect.disabled=true
  connect.textContent=qr?'生成中…':c.frame?'读取中…':'连接中…'
  message('feedback','')
  $('hint').textContent=qr?'正在核对版本并生成真机码，请稍候。':'正在等待抖音返回画面…'
  screenArea.classList.add('busy')
  try {
    const r=await request(endpoint(c,op),{view:c.view,frame:c.frame,...extra})
    if(c!==current) return
    const img=new Image(); img.src='data:image/png;base64,'+r.image
    await img.decode()
    if(c!==current) return
    img.alt=qr?'抖音真机预览码':'抖音沙箱画面'
    screenArea.replaceChildren(img)
    if(qr) {
      $('hint').textContent=`用抖音扫码预览${r.expires?'，有效至 '+r.expires:''}`
    } else {
      c.frame=r.frame
      $('hint').textContent='抖音沙箱 · 点按画面逐帧测试，不支持拖动和长按。'
      img.className='interactive'
      img.onclick=e=>{
        const rect=img.getBoundingClientRect()
        action(c,'tap',{x:Math.floor((e.clientX-rect.left)*375/rect.width),y:Math.floor((e.clientY-rect.top)*812/rect.height)})
      }
    }
  } catch(e) {
    if(c!==current) return
    c.frame=null
    screenArea.querySelector('img')?.removeAttribute('class')
    if(screenArea.querySelector('img')) screenArea.querySelector('img').onclick=null
    $('hint').textContent=qr?'真机码未更新':'沙箱未连接，画面不可操作。'
    message('feedback',e.message)
  } finally {
    if(current===c) {
      screenArea.classList.remove('busy')
      connect.textContent=qr?(screenArea.querySelector('img')?'重新生成':'生成真机码'):c.frame?'刷新画面':'连接沙箱'
      c.busy=connect.disabled=false
    }
  }
}
connect.onclick=()=>action(current,current.mode==='qr'?'preview':current.frame?'shot':current.mode)
for(const b of $('modes').children) b.onclick=()=>{if(current.mode!==b.dataset.mode)openWork(current.w,b.dataset.mode)}
$('restart').onclick=()=>openWork(current.w,'h5')
for(const button of document.querySelectorAll('.close')) button.onclick=()=>button.closest('dialog').close()
let poll
async function sharing(data) {
  clearTimeout(poll)
  try {
    const result=await request('/api/sharing',data)
    if(!$('sharing').open) return
    const active=!!result.address
    $('setup').hidden=active
    $('active').hidden=!active
    message('share-error','')
    if(!active) {
      $('addresses').replaceChildren(...result.addresses.map(ip=>new Option(ip,ip)))
      $('start').disabled=!result.addresses.length
      if($('start').disabled) message('share-error','尚未发现局域网地址，请先连接 Wi-Fi。')
      return
    }
    $('link').textContent=`http://${result.address}:${location.port}`
    $('expires').textContent=`${time(result.until)} 自动关闭 · 只确认自己手机上的编号`
    const requests=$('requests');requests.replaceChildren()
    for(const phone of result.phones) {
      const row=node('div',''),accept=node('button',phone.allowed?'断开':'允许连接')
      accept.onclick=()=>sharing({number:phone.number,approve:!phone.allowed})
      row.append(node('span',`${phone.number} · ${phone.allowed?'已连接':'待确认'}`),accept)
      requests.append(row)
    }
    poll=setTimeout(()=>sharing(),2200)
  } catch(e) {message('share-error',e.message)}
}
$('sharing').onclose=()=>clearTimeout(poll)
$('share').onclick=()=>{$('sharing').showModal();sharing()}
$('start').onclick=()=>sharing({start:$('addresses').value})
$('stop').onclick=()=>sharing({stop:true})
window.addEventListener('DOMContentLoaded',init,{once:true})
$('clear').onclick=()=>{if(!library?.items.length)return init();$('query').value='';filter='all';deskUI.states.selectedIndex=0;render();$('query').focus()}
const theme=dark=>{document.documentElement.dataset.theme=dark?'dark':'light';$('theme').setAttribute('aria-pressed',String(dark));document.querySelector('meta[name=theme-color]').content=dark?'#191a1c':'#ffffff'}
let preference
try{preference=localStorage.getItem('studio-theme')}catch{}
theme(preference?preference==='dark':matchMedia('(prefers-color-scheme:dark)').matches)
$('theme').onclick=()=>{theme(document.documentElement.dataset.theme!=='dark');try{localStorage.setItem('studio-theme',document.documentElement.dataset.theme)}catch{}}
document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')&&!deskUI?.tab()){e.preventDefault();$('query').focus()}})

function mountStudio(){
 const localOnly=()=>library.mobile||library.offline||library.readOnly===true
 const localCall=(w,action,extra={})=>request(endpoint({w},'manage'),{action,...extra})
 const el=(tag,text='',cls='')=>{const n=node(tag,text);n.className=cls;return n}
 const button=(text,fn,cls='soft')=>{const n=el('button',text,cls);n.type='button';n.onclick=async()=>{if(n.disabled)return;n.disabled=true;try{await fn()}catch(e){alert(e.message)}finally{n.disabled=false}};return n}
 const select=(title,options)=>{const n=el('select');n.setAttribute('aria-label',title);for(const [value,label] of options)n.add(new Option(label,value));return n}
 const row=(...nodes)=>{const n=el('div','','flow');n.append(...nodes);return n}
 const date=t=>t?time(/^\d{10}$/.test(t)?Number(t)*1000:t):'未记录'
 const opt=w=>[w.slug,w.title]
 const tabs=['作品','测试','发布','数据','设置'],icons=['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M8 3h8 M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3 M8 15h8','M12 16V3 M6 9l6-6 6 6 M4 14v7h16v-7','M4 20V10 M12 20V4 M20 20v-7','M3 7h5m4 0h9 M3 17h9m4 0h5 M8 5h4v4H8z M12 15h4v4h-4z']
 const bar=el('nav','','dock'),pane=el('section','','desk wrap'),sheet=el('dialog','','pop sheet')
 bar.setAttribute('aria-label','工作台导航');document.body.classList.add('v2');document.body.append(pane,bar,sheet)
 let tab=0,active='',device='',lastGrid=0
 const sections=['全部状态','草稿','开发中','待审核','审核中','已发布','已驳回','未核实']
 const states=select('作品状态',sections.map(t=>[t,t])),order=select('作品排序',[['recent','最近更新'],['name','名称排序'],['old','最早更新']])
 try{order.value=localStorage.getItem('sort-v2')||'recent'}catch{}
 if(!order.value)order.value='recent'
 const tools=row(states,order);tools.classList.add('sorter');$('filters').after(tools)
 function sort(){const dir=order.value==='old'?1:-1,stamp=w=>Date.parse(w.updatedAt||w.checkedAt)||0
  library.items.sort((a,b)=>order.value==='name'?a.title.localeCompare(b.title,'zh'):dir*(stamp(a)-stamp(b)));render()}
 order.onchange=()=>{try{localStorage.setItem('sort-v2',order.value)}catch{}sort()};states.onchange=sort
 tabs.forEach((name,i)=>{const b=button(name,()=>go(i),'');b.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[i]+'"/></svg>');bar.append(b)})
 function changed(){return [...pane.querySelectorAll('input,textarea,select[data-initial]')].some(n=>n.value!==(n.dataset.initial??n.defaultValue))}
 function discard(){return !send.open&&!releaseBusy&&(!changed()||confirm('资料还未保存，确定放弃编辑？'))}
 const canSync=()=>{if(releaseBusy||send.open||changed()){alert('请先完成当前操作或保存资料。');return false}return true}
 window.addEventListener('beforeunload',e=>{if(changed()||releaseBusy){e.preventDefault();e.returnValue=''}})
 const positions=new Map()
 function go(i,slug=active){
  if(!discard())return
  positions.set(tab+':'+active,scrollY);if(!tab)lastGrid=scrollY
  active=slug;tab=i;sheet.close();show();window.scrollTo(0,i?positions.get(i+':'+active)||0:lastGrid)
  if(!i)[...$('gallery').querySelectorAll('.tile')].find(b=>b.dataset.slug===active)?.focus({preventScroll:true})
  else pane.querySelector('h1')?.focus({preventScroll:true})
 }
 const refresh=()=>{if(!changed()&&!releaseBusy&&!send.open)show()}
 function details(w){active=w.slug;
  sheet.replaceChildren(row(el('h2',w.title),button('关闭',()=>sheet.close())),el('p',[category(w),w.version,date(w.updatedAt)].filter(Boolean).join(' · ')),el('p',w.linked?'已绑定本地工程':'仅工作台记录'),el('p',w.h5?'独立 H5 可用':'没有独立 H5'))
  if(w.h5||w.linked)sheet.append(button(w.h5?'直接试玩':'查看卡面',()=>{sheet.close();openWork(w,w.h5?'h5':'card')},'primary'))
  sheet.append(row(button('测试',()=>go(1)),button('发布与审核',()=>go(2))))
  if(w.linked&&!localOnly())sheet.append(button('查看运营数据',()=>go(3)));sheet.showModal()
 }
 const deviceMenu=select('模拟手机尺寸',[['','自适应'],['360x800','360 × 800'],['375x812','375 × 812'],['390x844','390 × 844'],['430x932','430 × 932']])
 function resize(){const frame=screenArea.querySelector('iframe');if(!frame)return
  if(!device||player.classList.contains('immersive')){frame.removeAttribute('style');return}
  const [x,y]=device.split('x').map(Number);Object.assign(frame.style,{position:'absolute',width:x+'px',height:y+'px',maxWidth:'none',maxHeight:'none',transform:'scale('+Math.min(screenArea.clientWidth/x,screenArea.clientHeight/y)+')'})
 }
 new ResizeObserver(resize).observe(screenArea);deviceMenu.onchange=()=>{device=deviceMenu.value;resize()}
 const full=button('全屏',async()=>{const on=player.classList.toggle('immersive');full.textContent=on?'退出全屏':'全屏';resize();try{if(on&&player.requestFullscreen)await player.requestFullscreen();else if(document.fullscreenElement)await document.exitFullscreen()}catch{}})
 const controls=row(deviceMenu,full);controls.classList.add('testbar');$('modes').after(controls)
 player.addEventListener('close',()=>{player.classList.remove('immersive');full.textContent='全屏';if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})})
 function setup(w,mode){deviceMenu.hidden=full.hidden=mode!=='h5';if(mode!=='h5'){player.classList.remove('immersive');full.textContent='全屏'}
  requestAnimationFrame(resize)
 }
 function panel(title){const box=el('article');box.append(el('h2',title));pane.append(box);return box}
 function testsPage(w){const box=panel('选择测试方式'),buttons=row();box.append(buttons)
  for(const [k,t] of [['h5','H5 试玩'],['card','卡面'],['landing','落地页'],['qr','真机预览码']])if(k==='h5'?w.h5:k==='qr'?(w.linked&&!localOnly()):w.linked)buttons.append(button(t,()=>openWork(w,k)))
  if(!w.h5)box.append(el('p','没有独立 H5 原型'))
  if(!buttons.childElementCount)box.append(el('p','未绑定可测试工程。'))
  if(w.linked)box.append(button('查看发布状态',()=>go(2)))
 }
 function releasePage(w){
  const host=el('section','','publication');pane.append(host)
  const allowed=w.linked&&!localOnly()
  if(allowed)publication({host,w,changed,localCall})
  else host.append(el('p',library.mobile?'访客仅可试玩和查询审核。':'请先绑定本地工程，再核对发布状态。'),button('返回作品库',()=>go(0)))
  if(w.linked&&!localOnly()){
   const ops=panel('审核与工作流');ops.append(button('审核记录',()=>showLocal(w,'review')),button('校验与阶段管理',()=>showLocal(w,'release')))
  }
 }
 function show(){pane.oninput=pane.onchange=null;pane.replaceChildren();$('library').hidden=!!tab;pane.hidden=!tab;[...bar.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)))
  if(!tab){sort();return}
  const heading=el('h1',tabs[tab]);heading.tabIndex=-1;pane.append(heading)
  if(tab===4){const info=panel('本机与连接');info.append(el('p',$('source').textContent),el('p',localOnly()||!library.writes?'管理写操作已关闭。':'发布前需要核对版本并输入作品名。'));if(!$('share').hidden)info.append(button('手机访问',()=>$('share').click()));return}
  const works=library.items
  if(!works.length){pane.append(el('p','暂无作品，请用本地 CLI 新建记录后刷新。'),button('返回作品库',()=>go(0)));return}
  const picker=select('当前作品',works.map(opt));picker.value=works.some(w=>w.slug===active)?active:works[0].slug;active=picker.value;picker.onchange=()=>{if(!discard()){picker.value=active;return}active=picker.value;show();scrollTo(0,0)};picker.className='picker';pane.append(picker);const w=works.find(w=>w.slug===active)
  if(tab===1)testsPage(w)
  else if(tab===2)releasePage(w)
  else if(w.linked&&!localOnly())panel('运营数据').append(button('查询运营数据',()=>showLocal(w,'metrics')))
  else pane.append(el('p','此作品没有可用的运营数据，请核实绑定与权限。'))
 }
 return {details,setup,states,show,canSync,refresh,pick:(w,i)=>go(i,w.slug),tab:()=>tab}
}
