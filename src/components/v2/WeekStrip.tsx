import React from 'react';
import type {DayTimingCell} from '../../types/rooms';

interface WeekStripProps {
  days: DayTimingCell[];
  selectedDateIso: string;
  onSelectDay: (dateIso: string) => void;
}

export const WeekStrip: React.FC<WeekStripProps> = ({
  days,
  selectedDateIso,
  onSelectDay,
}) => {
  return (
    <div
      className="v2-week-strip"
      data-testid="v2-week-strip"
      role="tablist"
      aria-label="Next 7 days"
    >
      {days.slice(0, 7).map((day) => {
        const isSelected = day.dateIst === selectedDateIso;
        const dayNum = Number(day.dateIst.slice(8, 10)) || day.dateShort;
        return (
          <button
            key={day.dateIst}
            type="button"
            role="tab"
            aria-selected={isSelected}
            data-testid={`v2-week-day-${day.dateIst}`}
            onClick={() => onSelectDay(day.dateIst)}
            className={`v2-week-day${isSelected ? ' on' : ''}`}
          >
            <span style={{fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.02em'}}>
              {day.weekdayShort}
            </span>
            <span
              className="tnum"
              style={{
                fontSize: '13.5px',
                fontWeight: isSelected ? 700 : 600,
                color: isSelected ? 'var(--ink)' : 'var(--mut)',
              }}
            >
              {dayNum}
            </span>
            <span
              className={`v2-signal-dot ${day.level}`}
              aria-label={day.level}
            />
          </button>
        );
      })}
    </div>
  );
};
