export function run({w,local,blocking,evidence}) {
  const r=w.release
  if (!local.bound || !w.conversationId || w.projectId!==r.status?.projectId || !r.status?.loggedIn || r.status.conflicts.length) blocking.push('核对工程、登录和冲突')
  if(!w.tool?.ok || w.tool.updateAvailable!==false || w.tool.current!==w.tool.latest) blocking.push('CLI 未确认最新')
  if(!local.skillsReady) blocking.push('缺项目技能')
  if(local.name!==w.title) blocking.push('项目列表名称与开题不符')
  evidence.push(...[w.tool?.ref,r.refs?.['project.status']].filter(Boolean))
}
