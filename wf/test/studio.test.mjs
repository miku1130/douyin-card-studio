import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from '../board/server.mjs'
import { argumentsFor, summary } from '../board/manage.mjs'
import { coordinates } from '../board/sandbox.mjs'
import { reviewSummary } from '../board/library.mjs'
import { parameters } from '../adapters/douyin-card/index.mjs'
import { normalize } from '../adapters/douyin-card/normalize.mjs'

test('作品列表按官方 ID 匹配，仅保留所需字段',()=>{
  assert.deepEqual(parameters('project.list',{}, {page:2}),['list','--page','2','--page-size','50','--json'])
  const p={id:'card_1_ext',name:'同名作品',updatedAt:'2026-12-30T00:00:00Z'}
  const result=normalize('project.list',{projects:[{...p,url:'unused'}],total:1,page:1,pageSize:50})
  assert.deepEqual(result.data.projects,[p])
  assert.equal(normalize('project.list',{projects:[{...p,id:null}],total:1,page:1,pageSize:50}).ok,false)
})
test('审核状态与最近成功版本分开显示',()=>{
  const r={online:{publishVersion:'V1'},submissions:[{status:'failed',reasons:['原因']}],inFlight:false}
  assert.equal(reviewSummary(r).online,'V1')
  assert.equal(reviewSummary(r).status,'已驳回')
  assert.equal(reviewSummary({...r,inFlight:true}).status,'审核中')
  assert.equal(reviewSummary({...r,stale:true}).status,'未核实')
})
test('发布操作拒绝旧版本、未确认名称和缺失验收，不泄漏平台内部字段',()=>{
  const w={slug:'game',title:'测试作品',projectId:'internal',stage:'S6-submit',gates:{},release:{submissions:[],targetCodeVersion:'V1',commitId:'internal'}}
  const state=summary(w)
  assert.equal(JSON.stringify(state).includes('internal'),false)
  const args={revision:state.revision,confirm:w.title}
  for(const op of ['submit','precheck','withdraw','cancel','push','shell']) assert.throws(()=>argumentsFor(w,op,args))
  w.stage='S4-test'
  assert.throws(()=>argumentsFor(w,'verify',args))
  args.revision=summary(w).revision
  assert.throws(()=>argumentsFor(w,'verify',{...args,confirm:''}))
  assert.deepEqual(argumentsFor(w,'verify',args),['verify','game','--full'])
})
test('沙箱只接受当前视口内的整数点按',()=>{
  assert.equal(coordinates(374,811),'xy:374,811')
  for(const point of [[375,0],[0,812],[-1,4],[0.5,3],['2',3],[2,null]]) assert.throws(()=>coordinates(...point))
})
test('工作台只接受指定主机、同源 JSON 操作，允许从本地看板导航',()=>{
  const host='127.0.0.1:8316'
  const post=overrides=>validate({url:'/api/sync',method:'POST',headers:{host,origin:'http://'+host,'content-type':'application/json',...overrides}},host)
  post({})
  assert.throws(()=>post({host:'example.org'}))
  assert.throws(()=>post({origin:'null'}))
  assert.throws(()=>post({'content-type':'text/plain'}))
  const get=url=>validate({url,method:'GET',headers:{host,'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate'}},host)
  get('/')
  assert.throws(()=>get('/api/works'))
})

test('平台确认只允许创作者中心的有效入口，不自动点按',async()=>{
  const {validConfirmation}=await import('../adapters/douyin-card/confirm.mjs')
  for(const url of ['https://example.invalid/?cli_publish=test','https://creator.douyin.com/','http://creator.douyin.com/?cli_publish=test','https://creator.douyin.com/?cli_publish=a&cli_publish=b','https://creator.douyin.com/?cli_publish=a&redirect=test'])assert.equal(validConfirmation(url),false)
  assert.throws(()=>parameters('publish.confirmBrowser',{},{}),/不支持/)
})
