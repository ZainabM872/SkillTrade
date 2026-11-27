// Preserve older in-progress drafts when moving from start times to intervals.
export function normalizeAvailability(schedule = {}, duration = 60) {
  return Object.fromEntries(Object.entries(schedule).map(([day, intervals]) => [day,
    intervals.map(interval => {
      if (typeof interval !== 'string') return interval;
      const [hours, minutes] = interval.split(':').map(Number);
      const end = hours * 60 + minutes + duration;
      return {
        start_time: interval,
        end_time: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`,
      };
    }),
  ]));
}
