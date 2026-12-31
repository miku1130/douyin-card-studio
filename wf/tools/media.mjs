import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { check, digest, inside, read, root, text, workFile } from '../core/state.mjs'

const run=(exe,args)=>execFileSync(exe,args,{windowsHide:true,timeout:60000,maxBuffer:96*1024*1024,stdio:['ignore','pipe','pipe']})
export function inspectFile(file,role) {
  check(fs.statSync(file).isFile() && fs.statSync(file).size<64*1024*1024,'源文件须小于 64 MB')
  const sourceSha256=digest(fs.readFileSync(file))
  if (/\.(png|webp|jpe?g)$/i.test(file)) {
    const [width,height,channels,opaque,min,max]=run('magick',['identify','-format','%w,%h,%[channels],%[opaque],%[fx:minima.a],%[fx:maxima.a]',file+'[0]']).toString().trim().split(',')
    const transparent=opaque==='False' && +min===0 && +max>0
    const size=`${width}x${height}`
    const pass=role==='banner' ? ['1536x864','2560x1440'].includes(size) && opaque==='True' : role==='icon' ? ['512x512','1024x1024'].includes(size) && opaque==='True' : role==='subject' ? transparent && /\.(png|webp)$/i.test(file) : !role && +max>0
    return {pass,sourceSha256,size,transparent,channels,alpha:[+min,+max]}
  }
  check(/\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file),'不支持该素材类型')
  const probe=JSON.parse(run('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=sample_rate,channels,duration','-of','json',file])).streams[0]
  check(probe && +probe.duration>0 && +probe.duration<=360,'音轨缺失或时长不在 0 到 360 秒内')
  const pcm=run('ffmpeg',['-v','error','-nostdin','-i',file,'-map','0:a:0','-f','f32le','pipe:1'])
  const sampleRate=+probe.sample_rate, channels=probe.channels
  let peak=0, edge=0
  for(let j=0; j<pcm.length; j+=4) {
    const v=Math.abs(pcm.readFloatLE(j))
    peak=Math.max(peak,v)
    if(j<channels*4 || j>=pcm.length-channels*4) edge=Math.max(edge,v)
  }
  const duration=pcm.length/(channels*sampleRate*4), db=20*Math.log10(peak)
  return {pass:(!role || ['sfx','bgm'].includes(role)) && (role!=='sfx'||sampleRate===44100 && channels===1) && duration>0 && peak>0 && db<=-1 && edge<0.05,
    sourceSha256,sampleRate,channels,duration,peakDb:peak?+db.toFixed(3):null,edge:+edge.toFixed(4)}
}
export function design(w) {
  const dir=inside(root,w.projectDir)
  const raw=text(inside(dir,'DESIGN.md'))
  const parts=raw.split(/^#{1,4}\s+/m).map(s=>s.trim()).filter(s=>s.includes('\n'))
  const issues=[]
  const headings=[/^视觉方向/,/^素材(计划|清单)/,/^(兴趣卡|卡面)(说明)?\s*\n/,/^(兴趣卡)?落地页/,/^视觉交接契约/]
  for(const [i,re] of headings.entries()) if(!parts.some(s=>re.test(s))) issues.push(`DESIGN 缺少${['视觉方向','素材清单','卡面','落地页','视觉交接契约'][i]}`)
  const visual=parts.find(s=>headings[0].test(s))||''
  if (!/surface/i.test(visual) || !/#[0-9a-f]{6}/i.test(raw) || !/记忆点|焦点|主体|构图/.test(visual)) issues.push('视觉方向或语义色不完整')
  let contract
  try {contract=JSON.parse(parts.find(s=>headings[4].test(s))?.match(/```json\s+([\s\S]+?)```/i)?.[1])} catch {}
  if (!contract?.surface || !contract.mode || !Array.isArray(contract.assets) || !Array.isArray(contract.states) || !contract.states.length) issues.push('视觉交接契约 JSON 不完整')
  return {issues,contract,raw}
}
export function inventory(w,api,upload=false) {
  const {issues,contract,raw}=design(w)
  const assets=read(workFile(w,'assets.json'),[])
  check(Array.isArray(assets),'素材账本必须是数组')
  const dir=inside(root,w.projectDir)
  const ids=new Set(assets.map(a=>a.id))
  if(!assets.length || ids.size!==assets.length) issues.push('素材清单缺失或 ID 重复')
  for(const a of contract?.assets||[]) if (!ids.has(a.id)) issues.push(`缺设计素材 ${a.id}`)
  if (['press','drag'].includes(w.brief?.input) && !assets.some(a=>a.role==='sfx' && a.loop===true)) issues.push('缺持续输入循环拟音')
  for(const a of assets) {
    if(!/^[a-z0-9_-]+$/i.test(a.id||'') || !raw.includes(a.id) || !a.owner || !a.review?.trim() || /待审|不合格|未看|未通过|重做/.test(a.review) || a.rejected || !['subject','banner','icon','bgm','sfx'].includes(a.role)) issues.push(`清单或目检未通过：${a.id}`)
    try {
      const file=inside(dir,a.file)
      check(inside(inside(dir,'.tmp'),file)===file,'源文件不在工程 .tmp')
      const detected=inspectFile(file,a.role)
      if (!detected.pass || a.sourceSha256!==detected.sourceSha256 || (detected.size && (detected.size!==a.size || a.transparent!==detected.transparent)) || (detected.duration && (!(Math.abs(detected.duration-a.duration)<0.02) || a.sampleRate!==detected.sampleRate))) issues.push(`尺寸、透明度、音频或哈希不匹配：${a.id}`)
      if (!upload || a.url) {
        const mapped = a.location==='meta.icon' ? w.release.meta?.iconHash===digest(a.url||'') : a.location && text(inside(dir,a.location)).includes(a.url)
        if (!api.material(a.url) || !mapped) issues.push(`未回填：${a.id}`)
      }
    } catch {issues.push(`检查 ${a.id} 的源文件、回填位置和检测工具`)}
  }
  return {issues,assets}
}
