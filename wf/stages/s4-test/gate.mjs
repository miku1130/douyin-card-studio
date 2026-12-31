import { acceptance } from '../../tools/evidence.mjs'
export function run(ctx) {
  ctx.verifyBuild(ctx)
  return acceptance(ctx.w,ctx.local,ctx.blocking,ctx.evidence)
}
