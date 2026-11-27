import React from 'react';
import { useAccountSummary } from '../hooks/AccountSummary';

// Shared by older custom headers so their layout stays unchanged.
export default function LivePoints() {
  const { account } = useAccountSummary();
  return <>{account ? Number(account.point_balance) : '—'} points</>;
}
