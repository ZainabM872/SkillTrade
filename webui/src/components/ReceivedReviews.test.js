import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Profile from '../pages/profile';
import { useAccountSummary } from '../hooks/AccountSummary';
jest.mock('../hooks/AccountSummary',()=>({useAccountSummary:jest.fn()}));
jest.mock('./TeachingSkills',()=>()=>null);
jest.mock('./LearningGoals',()=>()=>null);
const feedback={review_id:'9',session_id:'15',rating:4,reviewer_name:'Sam',skill:'Photography',comment:'Clear explanations and useful feedback.',created_at:'2026-11-28T20:00:00Z'};
beforeEach(()=>{
 useAccountSummary.mockReturnValue({account:{name:'Alex',role:'student',point_balance:'30',average_rating:'4',review_count:1},error:''});
 HTMLDialogElement.prototype.showModal=jest.fn(function(){this.setAttribute('open','');});
 HTMLDialogElement.prototype.close=jest.fn(function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'));});
 global.fetch=jest.fn(async()=>({ok:true,json:async()=>({reviews:[feedback]})}));
});
afterEach(()=>jest.restoreAllMocks());
function open(){render(<MemoryRouter><Profile/></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:/4.0 rating \(1 review\)/}));}
test('the Profile rating opens the received comment, stars, reviewer and session',async()=>{
 open();expect(await screen.findByText(feedback.comment)).toBeInTheDocument();
 expect(screen.getByRole('dialog',{name:'Reviews received'})).toBeInTheDocument();
 expect(screen.getByText('Sam')).toBeInTheDocument();expect(screen.getByText(/Photography/)).toBeInTheDocument();
 expect(screen.getByLabelText('4 out of 5 stars')).toBeInTheDocument();
 expect(fetch).toHaveBeenCalledWith('/api/reviews/received',expect.objectContaining({credentials:'same-origin'}));
 fireEvent.click(screen.getByRole('button',{name:'Close'}));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
test('received reviews can be retried after a server error',async()=>{
 fetch.mockResolvedValueOnce({ok:false,json:async()=>({error:'Reviews unavailable.'})});open();
 expect(await screen.findByRole('alert')).toHaveTextContent('Reviews unavailable.');
 fireEvent.click(screen.getByRole('button',{name:'Try again'}));
 expect(await screen.findByText(feedback.comment)).toBeInTheDocument();
});
test('an account with no received reviews sees a clear empty state',async()=>{
 fetch.mockResolvedValue({ok:true,json:async()=>({reviews:[]})});open();
 expect(await screen.findByText(/No reviews yet. Feedback from completed sessions/)).toBeInTheDocument();
});
