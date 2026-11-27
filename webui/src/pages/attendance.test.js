import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import SavedAttendance from './attendance';
const session={session_id:'2',title:'Guitar',teacher_name:'Alex',learner_name:'Sam',your_role:'learner',mode:'online',status:'confirmed',start_time:'2026-11-27T10:00:00Z',arrival_open:true,ended:false};
beforeAll(()=>{HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};});
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch;});
function setup({ended=false,fail=false}={}){
 let own=null,reported=false;
 global.fetch=jest.fn(async(url,options={})=>{
  if(url.endsWith('/arrival')){if(fail)return {ok:false,json:async()=>({error:'Arrival is not open yet.'})};own={arrived_at:'2026-11-27T10:01:00Z',status:'pending'};}
  if(url.endsWith('/meetup'))own={...own,met_at:'2026-11-27T10:02:00Z'};
  if(url.endsWith('/no-show'))reported=true;
  return {ok:true,json:async()=>({session:{...session,ended,arrival_open:!ended,status:reported?'disputed':'confirmed'},own,partner:null,message:options.method==='POST'?'Saved attendance':undefined})};
 });
 return render(<MemoryRouter><SavedAttendance sessionId="2"/></MemoryRouter>);
}
test('arrival uses the saved session ID and is restored after remounting',async()=>{
 const page=setup();fireEvent.click(await screen.findByRole('button',{name:'Mark my arrival'}));
 expect(await screen.findByRole('button',{name:'Arrival saved'})).toBeDisabled();
 expect(fetch).toHaveBeenCalledWith('/api/sessions/2/attendance/arrival',expect.objectContaining({method:'POST',body:'{}'}));
 page.unmount();render(<MemoryRouter><SavedAttendance sessionId="2"/></MemoryRouter>);
 expect(await screen.findByRole('button',{name:'Arrival saved'})).toBeDisabled();
 expect(screen.getByRole('link',{name:'Go to session completion'})).toHaveAttribute('href','/session-started?sessionId=2');
});
test('meetup is distinct from point completion and requires saved arrival',async()=>{
 setup();expect(await screen.findByRole('button',{name:'We found each other'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Mark my arrival'}));await screen.findByRole('button',{name:'Arrival saved'});
 fireEvent.click(screen.getByRole('button',{name:'We found each other'}));expect(await screen.findByRole('button',{name:'Meetup saved'})).toBeDisabled();
 expect(fetch.mock.calls.some(([url])=>url.includes('/point-sessions/'))).toBe(false);
});
test('failed arrival shows a real error and stays available for retry',async()=>{
 setup({fail:true});fireEvent.click(await screen.findByRole('button',{name:'Mark my arrival'}));expect(await screen.findByRole('alert')).toHaveTextContent('Arrival is not open yet.');await waitFor(()=>expect(screen.getByRole('button',{name:'Mark my arrival'})).toBeEnabled());
});
test('missed-session report explains moderation and pauses payment',async()=>{
 setup({ended:true});fireEvent.click(await screen.findByRole('button',{name:'Report a missed session'}));
 fireEvent.change(screen.getByLabelText('What happened?'),{target:{value:'The teacher did not join.'}});
 fireEvent.click(screen.getByRole('button',{name:'Send for review'}));
 expect(await screen.findByText(/An attendance report is awaiting moderator review/)).toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Go to session completion'})).not.toBeInTheDocument();
 expect(fetch).toHaveBeenCalledWith('/api/sessions/2/attendance/no-show',expect.objectContaining({method:'POST',body:JSON.stringify({reason:'The teacher did not join.'})}));
});
