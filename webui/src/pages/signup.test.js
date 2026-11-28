import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Signup from './signup';

test('explains what the 15 welcome points actually cover', () => {
  render(<MemoryRouter><Signup /></MemoryRouter>);
  expect(screen.getByText('Start with 15 points')).toBeInTheDocument();
  expect(screen.getByText(/Enough for a 30-minute points lesson/)).toBeInTheDocument();
  expect(screen.queryByText(/first hour of learning/)).not.toBeInTheDocument();
});
