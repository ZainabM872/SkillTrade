const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createBookingRoutes} = require('./routes');
const {pointCost} = require('../points/pricing');
test('15 points per hour is calculated for every supported session length', () => {
  for(let minutes=30;minutes<=240;minutes+=30) assert.equal(pointCost(minutes),minutes/4);
  for(const value of [0,15,45,250,'60',null]) assert.throws(()=>pointCost(value),{status:400});
});
for(const [name,method,path,signedIn,protectedWrite,status] of [
 ['login required','GET','/api/sessions',false,true,401],
 ['teaching listings need login','GET','/api/teaching-listings',false,true,401],
 ['teaching listings are read only','POST','/api/teaching-listings',true,true,405],
 ['booking rejects cross-site writes','POST','/api/sessions',true,false,403],
 ['example session IDs rejected','GET','/api/sessions/example',true,true,400],
 ['GET cannot accept a request','GET','/api/sessions/2/accept',true,true,405]
]) test(name,async t=>{
 const handle=createBookingRoutes({pool:{connect:()=>{throw Error('must not access database')}},authenticate:async()=>signedIn?{userId:'2'}:null,isProtectedWrite:()=>protectedWrite});
 const server=http.createServer(async(req,res)=>{await handle(req,res,new URL(req.url,'http://localhost'))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const result=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method});assert.equal(result.status,status);
});
