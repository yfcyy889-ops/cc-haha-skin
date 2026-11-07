// Optional local workerd + D1 integration check. No production database or network.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
const root = resolve(import.meta.dirname, '..')
const load = createRequire(join(resolve(process.env.AUTH_WORKER_MODULE_ROOT || join(root, '.deploy/wrangler')), 'package.json'))
const { Miniflare, convertV4MiniflareOptions } = load('miniflare'), { build } = load('esbuild')
const output = await build({ stdin: { resolveDir: root, loader: 'ts', contents: `
  import worker, { d1 } from './apps/api/worker/worker.ts'
  import { migrate } from './apps/api/src/schema.ts'
  import { sha256Text } from './apps/api/src/http.ts'
  const at='2026-11-07T00:00:00.000Z', expires='2099-01-01T00:00:00.000Z'
  export default { async fetch(request, env) {
    const db=d1(env.DB), path=new URL(request.url).pathname
    if(path==='/setup') {
      await migrate(db)
      await db.batch([
        {sql:'INSERT INTO users(id,login,name,role,created_at) VALUES(1,?,?,?,?),(2,?,?,?,?)',params:['fixture-admin','Fixture admin','admin',at,'fixture-user','Fixture user','user',at]},
        {sql:'INSERT INTO sessions VALUES(?,?,?,?),(?,?,?,?)',params:[await sha256Text('a'.repeat(43)),1,at,expires,await sha256Text('b'.repeat(43)),2,at,expires]},
        {sql:'INSERT INTO email_auth_sessions VALUES(?,?,?)',params:[await sha256Text('b'.repeat(43)),2,'fixture-uid']},
      ])
      return Response.json({ok:true})
    }
    if(path==='/inspect') return Response.json({
      sessions:(await db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id=2')).n,
      bindings:(await db.get('SELECT COUNT(*) AS n FROM email_auth_sessions WHERE user_id=2')).n,
      audit:await db.all("SELECT action FROM audit WHERE target='user:2' ORDER BY id"),
    })
    return worker.fetch(request,env)
  }}
` }, bundle: true, format: 'esm', platform: 'browser', write: false })
const options = { modules: true, compatibilityDate: '2026-10-01', port: 0, script: output.outputFiles[0].text, d1Databases: ['DB'],
  bindings: { SECRET: 'fixture-only', PUBLIC_ORIGIN: 'https://fixture.invalid' }, outboundService: () => { throw new Error('External requests are forbidden in this check.') } }
const mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options)
const origin='https://fixture.invalid', results=[]
const call=(path,admin=true,body)=>mf.dispatchFetch(origin+path,{method:body===undefined?'GET':'POST',headers:{cookie:'hs_session='+(admin?'a':'b').repeat(43),origin,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
try {
  assert.equal((await call('/setup')).status,200)
  assert.equal((await call('/api/admin/users',false)).status,403)
  const users=await(await call('/api/admin/users')).json()
  assert.equal(users.items.length,2)
  assert.equal(users.items.find(user=>user.id===1).protected,true)
  assert.equal((await call('/api/admin/users/1/ban',true,{reason:'Fixture reason'})).status,403)
  for(const [action,body,changed] of [['ban',{reason:'Fixture ban'},true],['ban',{reason:'Fixture ban'},false],['unban',{},true],['unban',{},false]]) {
    const response=await call('/api/admin/users/2/'+action,true,body), result=await response.json()
    assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.changed,changed,action+' D1 meta.changes')
    results.push({action,changed:result.changed})
    assert.equal((await(await call('/api/me',false)).json()).user,null)
  }
  const state=await(await call('/inspect')).json()
  assert.equal(state.sessions,0);assert.equal(state.bindings,0)
  assert.deepEqual(state.audit.map(entry=>entry.action),['user-ban','user-unban'])
  const result={checkedAt:new Date().toISOString(),runtime:'local workerd with D1 binding',productionDatabaseTouched:false,externalRequests:0,results,state}
  if(process.env.USER_ADMIN_WORKER_CHECK_OUT) await writeFile(process.env.USER_ADMIN_WORKER_CHECK_OUT,JSON.stringify(result,null,2))
  console.log('Passed actual local workerd/D1 route, permission, trigger, session and changed-value checks.')
} finally {await mf.dispose()}
