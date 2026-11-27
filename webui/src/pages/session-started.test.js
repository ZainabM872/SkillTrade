import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SessionStarted from './session-started';
jest.mock('./skill-points',()=>function MockPoints({sessionId}) {return <div>Database session: {sessionId || 'choose a real session'}</div>});
test('completion uses a real query session ID',()=>{render(<MemoryRouter initialEntries={['/session-started?sessionId=2']}><SessionStarted/></MemoryRouter>);expect(screen.getByText('Database session: 2')).toBeInTheDocument()});
test('completion preserves database session IDs passed from meetup pages',()=>{render(<MemoryRouter initialEntries={[{pathname:'/session-started',state:{session:{session_id:7}}}]}><SessionStarted/></MemoryRouter>);expect(screen.getByText('Database session: 7')).toBeInTheDocument()});
test('demo and listing IDs never become payment IDs',()=>{render(<MemoryRouter initialEntries={[{pathname:'/session-started',state:{session:{id:'demo',listing_id:7}}}]}><SessionStarted/></MemoryRouter>);expect(screen.getByText('Database session: choose a real session')).toBeInTheDocument()});
