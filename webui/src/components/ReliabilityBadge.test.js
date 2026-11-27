import React from 'react';
import {render,screen} from '@testing-library/react';
import ReliabilityBadge from './ReliabilityBadge';
test('no history does not imply perfect reliability',()=>{render(<ReliabilityBadge value={null}/>);expect(screen.getByText('No attendance history yet')).toBeInTheDocument();});
test('a real zero is shown as zero and counts explain the score',()=>{render(<ReliabilityBadge value="0.00" total="1"/>);expect(screen.getByText('0% reliable · 1 recorded session')).toBeInTheDocument();});
test('saved attendance ratio is shown as a percentage',()=>{render(<ReliabilityBadge value="0.80" total="5"/>);expect(screen.getByText('80% reliable · 5 recorded sessions')).toBeInTheDocument();});
