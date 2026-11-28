import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SkillPoints from './skill-points';
const session = {session_id:'2',skill:'Guitar',partner:'Alex',your_role:'teacher',point_cost:'7.5',status:'confirmed',can_confirm:true,start_time:'2026-10-01T10:00:00Z',settled:false,your_confirmation:false};
function open({future=false,fail=false,settled=false}={}){
 global.fetch=jest.fn(async(url,options={})=>{
  if(url.endsWith('/confirm'))return {ok:!fail,json:async()=>fail?{error:'The learner does not have enough points.'}:{settled:false,message:'Your confirmation is saved. Waiting for the other participant.'}};
  if(url==='/api/point-sessions')return {ok:true,json:async()=>({sessions:[{...session,can_confirm:!future,settled,status:settled?'completed':'confirmed'}]})};
  return {ok:true,json:async()=>({account:{name:'Sam',point_balance:'22.5'},transactions:[{transaction_id:'1',description:'Guitar',type:'session',direction:'earned',amount:'7.5',created_at:'2026-10-01T10:00:00Z'}]})};
 });
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
}
afterEach(()=>jest.restoreAllMocks());
test('saved decimal balance and history render without rounding to whole points',async()=>{open();expect(await screen.findByText('22.5 points')).toBeInTheDocument();expect(screen.getByText('+7.5')).toBeInTheDocument()});
test('future sessions cannot be confirmed',async()=>{open({future:true});await screen.findByText('22.5 points');expect(screen.getByRole('button',{name:'Confirm session'})).toBeDisabled()});
test('confirmation sends no price or account IDs and displays waiting rather than fake completion',async()=>{open();jest.spyOn(window,'confirm').mockReturnValue(true);await screen.findByText('22.5 points');fireEvent.click(screen.getByRole('button',{name:'Confirm session'}));expect(await screen.findByRole('status')).toHaveTextContent('Waiting for Alex');expect(fetch).toHaveBeenCalledWith('/api/point-sessions/2/confirm',expect.objectContaining({method:'POST',body:JSON.stringify({confirmed:true})}));expect(screen.queryByRole('link',{name:'Rate your session'})).not.toBeInTheDocument()});
test('failed payment remains actionable and shows the real server error',async()=>{open({fail:true});jest.spyOn(window,'confirm').mockReturnValue(true);await screen.findByText('22.5 points');fireEvent.click(screen.getByRole('button',{name:'Confirm session'}));expect(await screen.findByRole('alert')).toHaveTextContent('not have enough points');await waitFor(()=>expect(screen.getByRole('button',{name:'Confirm session'})).toBeEnabled())});
test('settled completed sessions offer ratings but no second charge button',async()=>{open({settled:true});await screen.findByText('22.5 points');expect(screen.getByRole('link',{name:'Rate your session'})).toHaveAttribute('href','/rate-session?sessionId=2');expect(screen.queryByRole('button',{name:'Confirm session'})).not.toBeInTheDocument()});

test('a learning-only learner sees spending, not a claim that they received the teaching reward',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,booking_kind:'points',your_role:'learner',redemption_cost:'60',settled:true,status:'completed'}]}:{account:{name:'Sam',point_balance:'15',available_points:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText('You paid 60 points')).toBeInTheDocument();
 expect(screen.queryByText('You earned 7.5 points')).not.toBeInTheDocument();
});
test('a disputed linked swap explains why the other lesson cannot finish yet',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,booking_kind:'swap',completion_blocked:true}]}:{account:{name:'Sam',point_balance:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText(/linked swap lesson must be accepted/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Confirm session'})).toBeDisabled();
});

test('an existing confirmation checks status without submitting attendance again',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,your_confirmation:true}]}:{account:{name:'Sam',point_balance:'30',available_points:'0',reserved_points:'30'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText('Waiting for partner')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Check status'}));
 await waitFor(()=>expect(fetch.mock.calls.filter(([url])=>url==='/api/point-sessions')).toHaveLength(2));
 expect(fetch.mock.calls.some(([url])=>url.endsWith('/confirm'))).toBe(false);
});
test('an attendance review never offers a completion button',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,status:'disputed'}]}:{account:{name:'Sam',point_balance:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText('Under review')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Confirm session'})).not.toBeInTheDocument();
});

test.each([
 ['swap','teacher',false,'You earn 7.5 points'],
 ['points','teacher',false,'You earn 7.5 points'],
 ['points','learner',false,'You pay 30 points'],
 ['community','learner',false,'You pay 0 points'],
 ['community','teacher',false,'You earn 0 points'],
 ['swap','teacher',true,'You earned 7.5 points'],
])('shows a clear personal outcome for %s / %s',async(kind,role,settled,outcome)=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,booking_kind:kind,your_role:role,redemption_cost:'30',settled,status:settled?'completed':'confirmed'}]}:{account:{name:'Sam',point_balance:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText(outcome)).toBeInTheDocument();
 expect(screen.queryByText('No points required')).not.toBeInTheDocument();
 expect(screen.queryByText('Ready to confirm')).not.toBeInTheDocument();
});

test.each(['','2'])('groups a swap with one reward while preserving focused views: %s',async sessionId=>{
 const teaching={...session,booking_kind:'swap',skill:'Guitar',your_role:'teacher',partner_session_id:'3'};
 const learning={...session,session_id:'3',booking_kind:'swap',skill:'Photography',your_role:'learner',partner_session_id:'2'};
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[teaching,learning]}:{account:{name:'Sam',point_balance:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints sessionId={sessionId}/></MemoryRouter>);
 const swap=await screen.findByRole('region',{name:'Skill swap with Alex'});
 expect(within(swap).getByText('You teach')).toBeInTheDocument();
 expect(within(swap).getAllByText('You earn 7.5 points')).toHaveLength(1);
 expect(within(swap).queryByText('You pay 0 points')).not.toBeInTheDocument();
 if(!sessionId){
  expect(within(swap).getByText('You learn')).toBeInTheDocument();
  expect(within(swap).getByRole('heading',{name:'Photography'})).toBeInTheDocument();
  const confirmButtons=within(swap).getAllByRole('button',{name:'Confirm session'});
  jest.spyOn(window,'confirm').mockReturnValue(true);
  fireEvent.click(confirmButtons[1]);
  await waitFor(()=>expect(fetch).toHaveBeenCalledWith('/api/point-sessions/3/confirm',expect.objectContaining({method:'POST',body:JSON.stringify({confirmed:true})})));
  expect(fetch.mock.calls.some(([url])=>url==='/api/point-sessions/2/confirm')).toBe(false);
 }else{
  expect(within(swap).queryByRole('heading',{name:'Photography'})).not.toBeInTheDocument();
  expect(within(swap).getByRole('link',{name:'View your learning lesson'})).toHaveAttribute('href','/sessions/3');
 }
});
