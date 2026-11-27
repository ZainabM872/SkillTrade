import React from 'react';
import { useLocation } from 'react-router-dom';
import SkillPoints from './skill-points';

// Use only a database session ID. Router demo/listing IDs are never payment IDs.
export default function SessionStarted() {
  const location = useLocation();
  const queryId = new URLSearchParams(location.search).get('sessionId');
  const stateId = location.state?.sessionId ?? location.state?.session?.session_id;
  const sessionId = queryId ?? (stateId == null ? '' : String(stateId));
  return <SkillPoints key={sessionId} sessionId={sessionId} />;
}
