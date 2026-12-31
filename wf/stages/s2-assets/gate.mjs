import { inventory } from '../../tools/media.mjs'
import { relative, workFile } from '../../core/state.mjs'
export function run({w,api,blocking,evidence}) {
  const {issues,assets}=inventory(w,api)
  blocking.push(...issues)
  if(assets.length) evidence.push(relative(workFile(w,'assets.json')))
  return {items:assets.length}
}
