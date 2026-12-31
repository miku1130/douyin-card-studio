import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const base = fileURLToPath(new URL('../', import.meta.url))
export const root = path.dirname(path.resolve(base))
export const works = path.join(root, 'works')
export const now = () => new Date().toISOString()
export const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
export const digest = value => createHash('sha256').update(value).digest('hex')
export const relative = file => path.relative(root, file).replaceAll('\\', '/')
export const stages = ['brief', 'project', 'assets', 'build', 'test', 'prepare', 'submit', 'review', 'operate'].map((name, i) => `S${i}-${name}`)
export const names = ['开题', '准入与立项', '素材生成', '制作', '测试与验收', '发布准备', '预检与提交', '审核上线', '运营迭代']
export const devices = ['振动', '音频首帧与持续声', '多指', '冷启动', '跨宿主跳转']
export function check(test, message, code = 'INVALID_INPUT') {
  if (!test) throw Object.assign(new Error(message), { code })
}
export function stage(value) {
  const s = String(value).toLowerCase()
  const i = stages.findIndex(v => v.toLowerCase() === s || v.slice(0, 2).toLowerCase() === s)
  check(i >= 0, '阶段须为 S0 至 S8 或完整阶段名')
  return i
}
export function slugOf(s) {
  check(typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{0,55}$/.test(s) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s), '作品标识须为小写字母、数字、短横线或下划线')
  return s
}
export function inside(dir, file) {
  check(typeof file === 'string' && file.length, '缺少文件路径')
  const full = path.resolve(dir, file)
  const sub = path.relative(dir, full)
  check(sub && !sub.startsWith('..') && !path.isAbsolute(sub) && !sub.includes(':'), '路径不在指定目录内')
  let p = path.resolve(dir)
  for (const part of ['', ...sub.split(path.sep)]) {
    p = path.join(p, part)
    check(!fs.lstatSync(p, {throwIfNoEntry:false})?.isSymbolicLink(), '目录或文件不可为软链接')
  }
  return full
}
export const workFile = (w, f) => inside(works, `${slugOf(w.slug)}/${f}`)
export const text = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '') : ''
export function read(f, fallback) {
  if (!fs.existsSync(f)) return fallback
  try { return JSON.parse(text(f)) } catch { throw new Error(`JSON 无法解析：${relative(f)}`) }
}
export function write(f, data) {
  fs.mkdirSync(path.dirname(f), {recursive:true})
  const tmp = `${f}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', {flag:'wx', mode:0o600})
    fs.renameSync(tmp, f)
  } finally { fs.rmSync(tmp, {force:true}) }
}
export async function locked(key, fn) {
  fs.mkdirSync(works, {recursive:true})
  const file = inside(works, `.${slugOf(key)}.lock`)
  try { fs.writeFileSync(file, String(process.pid), {flag:'wx'}) } catch (e) {
    if (e.code !== 'EEXIST') throw e
    throw new Error(`有操作尚未结束，检查进程 ${text(file)} 和 ${relative(file)}`)
  }
  try { return await fn() } finally { fs.unlinkSync(file) }
}
export function list() {
  if (!fs.existsSync(works)) return []
  return fs.readdirSync(works, {withFileTypes:true}).filter(e => e.isDirectory() && /^[a-z0-9]/.test(e.name) && fs.existsSync(workFile({slug:e.name}, 'state.json'))).map(e => load(e.name))
}
export function load(slug) {
  const w = read(workFile({slug}, 'state.json'))
  check(w?.slug === slug, `找不到作品 ${slug}，先运行 doctor 或 new`)
  stage(w.stage)
  return w
}
export function init(slug, title, platform, i = 0) {
  return { slug:slugOf(slug), title, platform, projectDir:null, projectId:null, stage:stages[i], stageEnteredAt:now(),
    gates:{}, release:{submissions:[]}, metrics:[], unverified:devices.map(d => `真机${d}`), blocking:[], next:null }
}
export function event(w, type, summary, ref = null) {
  const file = workFile(w, 'events.jsonl')
  fs.mkdirSync(path.dirname(file), {recursive:true})
  fs.appendFileSync(file, JSON.stringify({ts:now(), type, stage:w.stage, summary, ref})+'\n', {mode:0o600})
}
export function save(w, type, summary, ref) {
  write(workFile(w, 'state.json'), w)
  event(w, type, summary, ref)
}
export function move(w, to, reason) {
  const prev = w.stage
  if (to <= stage(prev)) {
    for (let i=to; i<stages.length; i++) {
      const g = w.gates[`S${i}`]
      if (g) g.invalidatedAt = now()
    }
    delete w.release.precheckReceipt
    w.round = (w.round || 0) + 1
  }
  w.stage = stages[to]
  w.stageEnteredAt = now()
  event(w, 'transition', `${prev} → ${w.stage}：${reason}`)
}
export const command = args => `${process.platform === 'win32' ? '.\\wf.ps1' : 'node wf/wf.mjs'} ${args.join(' ')}`
