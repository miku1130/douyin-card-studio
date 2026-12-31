export function run(ctx) {
  ctx.verifyBuild(ctx)
  return {tests:ctx.w.tests.total}
}
