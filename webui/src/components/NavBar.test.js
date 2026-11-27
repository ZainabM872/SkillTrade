import React from 'react';
import {render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import NavBar from './NavBar';
import {useAccountSummary} from '../hooks/AccountSummary';
jest.mock('../hooks/AccountSummary',()=>({useAccountSummary:jest.fn(),accountInitials:()=> 'SM'}));
function open(role){useAccountSummary.mockReturnValue({account:{role,point_balance:15,name:'Sam'}});render(<MemoryRouter initialEntries={['/explore']}><NavBar/></MemoryRouter>);}
test('moderator can return to moderation from Explore',()=>{open('moderator');expect(screen.getByRole('link',{name:'Moderation'})).toHaveAttribute('href','/moderation');expect(screen.queryByRole('link',{name:'Administration'})).not.toBeInTheDocument();});
test('administrator has links to both trusted workspaces',()=>{open('admin');expect(screen.getByRole('link',{name:'Moderation'})).toHaveAttribute('href','/moderation');expect(screen.getByRole('link',{name:'Administration'})).toHaveAttribute('href','/administration');});
test('ordinary accounts do not see staff navigation',()=>{open('student');expect(screen.queryByRole('link',{name:'Moderation'})).not.toBeInTheDocument();expect(screen.queryByRole('link',{name:'Administration'})).not.toBeInTheDocument();});
