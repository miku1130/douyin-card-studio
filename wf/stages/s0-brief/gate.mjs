import { briefIssues } from '../../core/prompts.mjs'
import { digest, read, relative, workFile, text } from '../../core/state.mjs'
export function run({w,api,blocking,evidence}) {
  const json=workFile(w,'brief.json'),md=workFile(w,'brief.md'),b=read(json)
  if(!b || !text(md)) return void blocking.push('请先完成并导入开题 brief.json')
  blocking.push(...briefIssues(w,b,api))
  if (w.brief?.hash!==digest(JSON.stringify(b))) blocking.push('开题已变化，用 brief 命令重新导入')
  evidence.push(relative(json),relative(md))
}
