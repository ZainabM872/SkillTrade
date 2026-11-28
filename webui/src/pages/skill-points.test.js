import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
test('future sessions cannot be confirmed',async()=>{open({future:true});await screen.findByText('22.5 points');expect(screen.getByRole('button',{name:'Confirm attendance & finish'})).toBeDisabled()});
test('confirmation sends no price or account IDs and displays waiting rather than fake completion',async()=>{open();jest.spyOn(window,'confirm').mockReturnValue(true);await screen.findByText('22.5 points');fireEvent.click(screen.getByRole('button',{name:'Confirm attendance & finish'}));expect(await screen.findByRole('status')).toHaveTextContent('Waiting for the other participant');expect(fetch).toHaveBeenCalledWith('/api/point-sessions/2/confirm',expect.objectContaining({method:'POST',body:JSON.stringify({confirmed:true})}));expect(screen.queryByRole('link',{name:'Rate your session'})).not.toBeInTheDocument()});
test('failed payment remains actionable and shows the real server error',async()=>{open({fail:true});jest.spyOn(window,'confirm').mockReturnValue(true);await screen.findByText('22.5 points');fireEvent.click(screen.getByRole('button',{name:'Confirm attendance & finish'}));expect(await screen.findByRole('alert')).toHaveTextContent('not have enough points');await waitFor(()=>expect(screen.getByRole('button',{name:'Confirm attendance & finish'})).toBeEnabled())});
test('settled completed sessions offer ratings but no second charge button',async()=>{open({settled:true});await screen.findByText('22.5 points');expect(screen.getByRole('link',{name:'Rate your session'})).toHaveAttribute('href','/rate-session?sessionId=2');expect(screen.queryByRole('button',{name:'Confirm attendance & finish'})).not.toBeInTheDocument()});

test('a learning-only learner sees spending, not a claim that they received the teaching reward',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,booking_kind:'points',your_role:'learner',redemption_cost:'60',settled:true,status:'completed'}]}:{account:{name:'Sam',point_balance:'15',available_points:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText('Learning points spent')).toBeInTheDocument();
 expect(screen.queryByText('Teaching reward received')).not.toBeInTheDocument();
});
test('a disputed linked swap explains why the other lesson cannot finish yet',async()=>{
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url==='/api/point-sessions'?{sessions:[{...session,booking_kind:'swap',completion_blocked:true}]}:{account:{name:'Sam',point_balance:'15'},transactions:[]}}));
 render(<MemoryRouter><SkillPoints/></MemoryRouter>);
 expect(await screen.findByText(/linked swap lesson must be accepted/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Confirm attendance & finish'})).toBeDisabled();
});
