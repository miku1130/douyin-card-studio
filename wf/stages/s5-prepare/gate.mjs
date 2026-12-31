export function run({w,id,local,blocking,evidence,readiness,green}) {
  if (!green(w,'S4',id)) blocking.push('当前候选缺 S4 通过记录')
  blocking.push(...readiness(w,local))
  evidence.push(...Object.values(w.release.refs||{}))
}
