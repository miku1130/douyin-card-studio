import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { base, command, inside, names, relative, root, stage, text, works, write } from '../core/state.mjs'
import { route } from '../core/routes.mjs'
import { next } from '../core/next.mjs'

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const icon=name=>text(path.join(base,`board/lucide/${name}.svg`))
const label=x=>esc(x==='human'?'创作者':x==='gpt'?'GPT':x==='claude'?'Claude':x)
const time=ts=>ts?new Date(ts).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}):'未采集'
function thumb(w) {
  if (w.projectDir) {
    const dir=inside(root,w.projectDir)
    for(const name of ['.tmp/icon.png','.tmp/icon.jpg','.tmp/art/icon-512.png','.tmp/art/icon.png','.tmp/art/icon-raw.png','.artifacts/interest-card-cover/cover.png']) {
      const file=inside(dir,name)
      if(!fs.existsSync(file)) continue
      try {
        const small=execFileSync('magick',[file+'[0]','-thumbnail','104x104^','-gravity','center','-extent','104x104','-strip','webp:-'],{windowsHide:true,timeout:8000})
        return `<img width="44" height="44" src="data:image/webp;base64,${small.toString('base64')}" alt="">`
      } catch {break}
    }
  }
  return `<b class="initial">${esc([...w.title][0])}</b>`
}
function copy(code) {
  return `<div class="cmd"><code>${esc(code)}</code><button type="button" title="复制命令" aria-label="复制命令">${icon('copy')}${icon('check')}</button></div>`
}
function row(w) {
  const r=w.release,n=next(w),i=stage(w.stage),issue=n.blocking
  const route0=route(w,0), current=n.executor, last=w.lastReceipt
  const status=r.stale?'未核实':r.pending?.status==='awaiting_confirmation'?'平台待确认':r.pending?'结果待查':r.inFlight?'审核中':r.task?'定时任务':r.submissions[0]?.status==='failed'?'已驳回':r.onlineVersion?'已发布':r.checkedAt?'未提交':'未立项'
  const primary=issue.length?`${esc(issue[0])}${issue.length>1?` <small>+${issue.length-1}</small>`:''}`:'无阻塞'
  const group=status==='已发布'&&!issue.length?'online':'todo'
  const tests=w.tests?`${w.tests.passed?'通过':'未通过'} · ${w.tests.total} 项`:'未运行'
  const gate=w.gates[`S${i}`]
  const action=esc(n.action)
  const title=esc(w.title)
  return `<details class="item" data-group="${group}" data-search="${esc(w.title+' '+w.slug)}">
    <summary><span class="work">${thumb(w)}<span><strong>${title}</strong><small>${esc(w.slug)} · ${esc(r.targetCodeVersion||'待定')}</small></span></span>
    <span class="stage"><b>S${i}</b> ${names[i]}<span class="track" aria-label="阶段 ${i+1}/9">${names.map((name,j)=>`<i title="S${j} ${name}" class="${j<=i?'on':''}"></i>`).join('')}</span></span>
    <span class="review ${group}"><span class="dot"></span>${status}<small>${r.onlineVersion?'最近成功 '+esc(r.onlineVersion):r.coverEditable?'封面可编辑':'尚无发布记录'}</small></span>
    <span class="block ${issue.length?'warn':''}">${primary}<small>${w.unverified.length} 项未验证</small></span>
    <span class="owner">${label(n.owner)}<small>${action}</small></span>${icon('chevron-down')}</summary>
    <div class="content"><section><h4>当前门禁 · S${i} ${gate && !gate.invalidatedAt?(gate.pass?'通过':'未通过'):'待核对'}</h4>
    ${issue.length?`<ul>${issue.map(s=>`<li>${esc(s)}</li>`).join('')}</ul>`:'无阻塞'}<h4>未验证</h4>${esc(w.unverified.join('、')||'无')}</section>
    <section><h4>验收证据</h4>本地测试 ${tests}<br>截图 ${w.local?.shots||0} 张 · 已验收 ${w.gates.S4?.reviewed||0} 类<br>封面 ${r.coverEditable===false?'锁定沿用':r.meta?.cover?'已配置':r.meta?'未配置':'未核实'}<h4>最近回执</h4>${esc(last?.action||'无')} · ${time(last?.at)}<br>${last?.ref?`<a href="${esc(last.ref.slice(6))}">查看脱敏回执 ${icon('arrow-up-right')}</a>`:''}<h4>执行分工</h4>开题 ${label(route0.agent)}${route0.model?' · '+esc(route0.model):''}<br>本步 ${label(current.agent)}${current.model?' · '+esc(current.model):''}</section>
    <section><h4>下一步 · ${label(n.owner)}</h4>${esc(n.action)}${copy(n.command)}<h4>状态核对</h4>${copy(command(['status',w.slug,'--json']))}<h4>阶段提示词</h4>${copy(n.prompt)}</section></div></details>`
}
export function board(records,pool) {
  const dest=inside(works,'board.html')
  const rows=records.map(row).sort((a,b)=>Number(a.includes('data-group="online"'))-Number(b.includes('data-group="online"')))
  const online=rows.filter(x=>x.includes('data-group="online"')).length
  const css=text(path.join(base,'board/style.css')),script=text(path.join(base,'board/interact.js'))
  const project=route(null,0), build=route(null,3)
  const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>卡片工作台 · 作品进度</title><style>${css}</style></head>
  <body><header><div class="line"><div class="brand">${icon('workflow')}卡片工作台</div><a href="http://127.0.0.1:8316/" title="在工作区运行 node wf/board/server.mjs 后打开" target="_blank" rel="noreferrer">试玩库${icon('arrow-up-right')}</a><span class="split"></span><span class="route">开题 <b>${label(project.agent)}</b> <em>→</em> 制作 <b>${label(build.agent)}</b></span><span class="time">${icon('clock-3')} ${time(new Date())} 快照</span></div></header>
  <main><div class="heading"><h1>作品进度</h1><label>${icon('search')}<input type="search" placeholder="搜索作品" aria-label="搜索作品"></label></div>
  <nav>${[['all','全部作品',records.length],['todo','待处理',records.length-online],['online','已发布',online],['pool','待开发池',pool.length]].map(([id,title,count])=>`<button data-tab="${id}" aria-pressed="${id==='all'}">${title} <span>${count}</span></button>`).join('')}</nav>
  <div id="projects"><div class="columns"><span>作品 / 候选版本</span><span>阶段进度</span><span>发布状态</span><span>门禁与验证</span><span>下一步</span></div>${rows.join('')}</div>
  <div id="pool" hidden>${pool.map(file=>`<div class="idea" data-search="${esc(file)}">${icon('layers')}<a href="../${encodeURI(file)}">${esc(path.basename(file,'.md'))}${icon('arrow-up-right')}</a>${copy(command(['new',`"${path.basename(file,'.md').replace(/^\d+-/,'')}"`,'--prompt-doc',`"${file}"`]))}</div>`).join('')}</div>
  <p id="empty" hidden>没有匹配的作品</p><footer>本地快照 · 只读 <span>最近成功版本不代表当前可访问</span></footer></main><script>${script}</script></body></html>`
  write(dest,html)
  return {file:relative(dest),works:records.length,online,pool:pool.length}
}
