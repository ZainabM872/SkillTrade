const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createAttendanceRoutes}=require('./routes');
for(const [name,path,method,loggedIn,protectedWrite,status]of[
 ['attendance needs login','/api/sessions/2/attendance','GET',false,true,401],
 ['arrival rejects cross-site writes','/api/sessions/2/attendance/arrival','POST',true,false,403],
 ['attendance needs a real ID','/api/sessions/demo/attendance','GET',true,true,400],
 ['GET cannot save arrival','/api/sessions/2/attendance/arrival','GET',true,true,405]
])test(name,async t=>{
 const handler=createAttendanceRoutes({pool:{connect:()=>{throw Error('must not read database')}},authenticate:async()=>loggedIn?{userId:'2'}:null,isProtectedWrite:()=>protectedWrite});
 const server=http.createServer((req,res)=>handler(req,res,new URL(req.url,'http://localhost').pathname));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const result=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method});assert.equal(result.status,status);
});
