import { randomUUID } from 'node:crypto'
import { event, now, relative, workFile, write } from './state.mjs'

export function clean(value) {
  if (Array.isArray(value)) return value.map(clean)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([k]) => !/token|cookie|password|credential|secret|userMessage|confirmId|confirmUrl|authorization|signature|privateKey|qrImage/i.test(k))
    .map(([k,v]) => [k,clean(v)]))
  if (typeof value !== 'string') return value
  return value.replace(/(?:https?|douyin|snssdk\d+):\/\/[^\s<>"'，。]+/gi,'[地址已隐藏]')
    .replace(/(?:bearer\s+|(?:cookie|token|authorization|password|secret|signature|confirm[-_]?id)\s*[:=]\s*)[^\r\n]+/ig,'[已隐藏]')
    .replace(/data:[^\s]+;base64,[a-z0-9+/=]+/gi,'[媒体已隐藏]').slice(0,3000)
}
export function archive(w, action, result) {
  const at = now()
  const file = workFile(w, `receipts/${at.replaceAll(':','')}-${action}-${randomUUID().slice(0,8)}.json`)
  const receipt = clean({at,action,ok:result.ok,data:result.data,error:result.error})
  write(file, receipt)
  const ref = relative(file)
  w.lastReceipt = {at,action,ok:result.ok,ref}
  event(w,'receipt',`${action}：${result.ok ? '成功' : receipt.error?.code || '失败'}`,ref)
  return {...receipt,ref}
}
