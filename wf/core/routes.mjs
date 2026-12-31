import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { base, check, read, root, stage, stages, write } from './state.mjs'

const configFile = path.join(base,'config.local.json')
export const config = () => read(configFile) ?? read(path.join(base,'config.json'))
const validId = s => typeof s === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}._:/-]{0,99}$/u.test(s)
function apply(current, opt = {}) {
  const agent = opt.agent ?? current.agent
  const model = opt.model === 'default' || opt.model===null ? null : (opt.model ?? (agent === current.agent ? current.model : null))
  check(validId(agent) && (!model || validId(model)), '执行者或模型标识无效')
  return { agent, model:model || null }
}
export function route(w, i, opt={}, global=config()) {
  const key = `S${i}`
  let current = apply(global.default, global.stages?.[key])
  current = apply(current, w?.routing?.default)
  current = apply(current, w?.routing?.stages?.[key])
  return apply(current, opt)
}
export const routes = w => Object.fromEntries(stages.map((s, i) => [s.slice(0,2),route(w,i)]))
export function configure(w, opt) {
  const cfg = w ? (w.routing ??= {stages:{}}) : config()
  const key = opt.stage ? `S${stage(opt.stage)}` : 'default'
  const target = opt.stage ? cfg.stages : cfg
  if (opt.reset) {
    check(w || opt.stage, '全局默认执行者不可删除')
    delete target[key]
  } else {
    check(opt.model || opt.agent, '请指定 --agent 或 --model')
    const before = opt.stage ? route(w, stage(opt.stage)) : (cfg.default ?? config().default)
    target[key] = apply(before, opt)
  }
  if (!w) write(configFile, cfg)
  return routes(w)
}
const isFile = f => fs.existsSync(f) && fs.statSync(f).isFile()
function claudeExecutable() {
  const home = process.env.USERPROFILE || process.env.HOME || ''
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude'
  for (const dir of [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), path.join(home, '.local', 'bin')]) {
    const file = path.join(dir, exe)
    if (isFile(file)) return {exe:file, prefix:[]}
    const cli = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')
    if (isFile(cli)) return {exe:process.execPath, prefix:[cli]}
  }
  // Claude 桌面客户端自带的 Claude Code 不在 PATH 时也用它跑子智能体
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Claude-3p', 'claude-code'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'Claude', 'claude-code')
  ].filter(r => r && fs.existsSync(r))
  const found = []
  for (const dir of roots) for (const v of fs.readdirSync(dir, {withFileTypes:true})) {
    if (!v.isDirectory()) continue
    for (const h of fs.readdirSync(path.join(dir, v.name), {withFileTypes:true})) {
      const file = path.join(dir, v.name, h.name, exe)
      if (h.isDirectory() && isFile(file)) found.push({v:v.name, file})
    }
  }
  found.sort((a,b) => b.v.localeCompare(a.v, undefined, {numeric:true}))
  return found[0] ? {exe:found[0].file, prefix:[]} : null
}
export function runner({agent, model}, i=0) {
  const found = claudeExecutable()
  // 允许 Agent 工具：子智能体可把互不依赖的子任务并行拆给多个下级子智能体，汇总后再串行写账本。
  const tools = i === 0 ? 'Read,Glob,Grep,Agent' : 'Read,Glob,Grep,Write,Edit,Bash,Agent'
  const agents = JSON.stringify({'wf-stage':{description:'抖音卡片工作流阶段执行子智能体',
    prompt:`你是抖音卡片工作流的阶段执行子智能体（分工标签：${agent}）。严格按任务消息里的阶段提示词完成当前阶段，直接使用工作区内的 wf 命令与工具，平台写操作必须在明确授权范围内，官方确认和安全验证由创作者本人完成；可把互不依赖的子任务用 Agent 工具并行交给多个子智能体，主执行者汇总后再串行写账本和跑门禁；不要并发调用同一作品的 wf 写命令，不要用 wf --dispatch 递归委派；无法继续时列出缺口和证据。`}})
  const args = [...(found?.prefix || []), '-p', '--no-session-persistence', '--permission-mode', 'acceptEdits',
    '--tools', tools, '--allowedTools', tools, '--agents', agents, '--agent', 'wf-stage']
  if (model) args.push('--model', model)
  return {available:Boolean(found), binary:'claude', args, exe:found?.exe || null, subagent:'wf-stage'}
}
// 委派统一交给 Claude Code 子智能体；过门与账本始终在子智能体之外独立处理。
export async function dispatch(selection, prompt, i) {
  check(!process.env.WF_DISPATCH, '不允许递归委派')
  const {exe, args} = runner(selection, i)
  check(exe, '未找到 Claude Code 客户端，无法委派子智能体', 'CLIENT_UNAVAILABLE')
  return new Promise((resolve, reject) => {
    let out = ''
    const p = spawn(exe, args, {cwd:root, windowsHide:true, env:{...process.env, WF_DISPATCH:'1'}, stdio:['pipe','pipe','ignore']})
    p.stdout.setEncoding('utf8').on('data', chunk => { out += chunk })
    p.on('error', reject)
    p.stdin.on('error', reject)
    p.on('close', code => code === 0 && out.trim() ? resolve(out.trim()) : reject(new Error(`Claude Code 子智能体执行未成功：${code}`)))
    p.stdin.end(prompt)
  })
}
