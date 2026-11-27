const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {createPointRoutes}=require('./routes');
async function request(t,{signedIn=true,method='GET',path='/api/points',protectedWrite=true}={}){
 let connections=0;
 const handle=createPointRoutes({pool:{connect:async()=>{connections++;throw new Error('private SQL detail')}},authenticate:async()=>signedIn?{userId:'2'}:null,isProtectedWrite:()=>protectedWrite});
 const server=http.createServer(async(req,res)=>{if(!await handle(req,res,new URL(req.url,'http://localhost').pathname)){res.writeHead(404);res.end('{}')}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const res=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method});return {status:res.status,data:await res.json(),connections};
}
test('point balances require a verified login',async t=>{const r=await request(t,{signedIn:false});assert.equal(r.status,401);assert.equal(r.connections,0)});
test('point confirmations reject cross-site writes',async t=>{const r=await request(t,{method:'POST',path:'/api/point-sessions/2/confirm',protectedWrite:false});assert.equal(r.status,403);assert.equal(r.connections,0)});
test('point confirmations reject fake session IDs',async t=>{const r=await request(t,{method:'POST',path:'/api/point-sessions/demo/confirm'});assert.equal(r.status,403);assert.equal(r.connections,0)});
test('a GET cannot settle points',async t=>{const r=await request(t,{path:'/api/point-sessions/2/confirm'});assert.equal(r.status,405);assert.equal(r.connections,0)});
test('database failures never expose internal details',async t=>{const r=await request(t);assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(r.data),/private SQL/)});
