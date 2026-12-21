import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import type { Row } from '../lib/appwrite';
import { calendarDateKey, getCalendarMonthDays, getCalendarWeekDays, localDateKey } from '../lib/calendar-utils';
import './month-calendar.css';

type CalendarSignup = Row & { opportunity: Row | null };
type CalendarView = 'month' | 'week' | 'day';
type CalendarPreferences = { view: CalendarView; eventColors: Record<string, string>; error: string };

function readCalendarPreferences(userId: number): CalendarPreferences {
  try {
    const raw = window.localStorage.getItem(`moxie-calendar-${userId}`);
    if (!raw) return { view: 'month', eventColors: {}, error: '' };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { view: 'month', eventColors: {}, error: 'Saved calendar preferences were invalid and have been reset.' };
    }
    const data = parsed as { view?: unknown; eventColors?: unknown };
    const view: CalendarView = data.view === 'week' || data.view === 'day' ? data.view : 'month';
    const eventColors: Record<string, string> = {};
    if (data.eventColors && typeof data.eventColors === 'object' && !Array.isArray(data.eventColors)) {
      for (const [id, color] of Object.entries(data.eventColors)) {
        if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) eventColors[id] = color;
      }
    }
    return { view, eventColors, error: '' };
  } catch {
    return { view: 'month', eventColors: {}, error: 'Could not read saved calendar preferences from this browser.' };
  }
}

function readableTextColor(color: string) {
  const channels = color.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (!channels) return '#2d1a3e';
  const [red, green, blue] = channels.slice(1).map(channel => parseInt(channel, 16) / 255);
  const luminance = [red, green, blue].map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * luminance[0] + 0.7152 * luminance[1] + 0.0722 * luminance[2] > 0.45 ? '#2d1a3e' : '#ffffff';
}

export default function MonthCalendar({ signups, userId, onBrowse, onOpenOpportunity }: { signups: CalendarSignup[]; userId: number; onBrowse: () => void; onOpenOpportunity: (opportunity: Row | null) => void }) {
  const [preferences] = useState(() => readCalendarPreferences(userId));
  const [view, setView] = useState<CalendarView>(preferences.view);
  const [eventColors, setEventColors] = useState(preferences.eventColors);
  const [storageError, setStorageError] = useState(preferences.error);
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const selectedDateKey = localDateKey(selectedDate);
  const days = useMemo(
    () => view === 'month'
      ? getCalendarMonthDays(selectedDate.getFullYear(), selectedDate.getMonth())
      : view === 'week'
        ? getCalendarWeekDays(selectedDate)
        : [{
          date: selectedDate,
          key: selectedDateKey,
          inCurrentMonth: true
        }],
    [view, selectedDate, selectedDateKey]
  );
  const today = localDateKey(new Date());
  const { eventsByDate, undatedCount } = useMemo(() => {
    const events = new Map<string, CalendarSignup[]>();
    let undated = 0;
    for (const signup of signups) {
      const dateKey = calendarDateKey(signup.opportunity?.event_date);
      if (!dateKey) {
        undated++;
        continue;
      }
      const dateEvents = events.get(dateKey) || [];
      dateEvents.push(signup);
      events.set(dateKey, dateEvents);
    }
    return { eventsByDate: events, undatedCount: undated };
  }, [signups]);
  const selectedEvents = eventsByDate.get(selectedDateKey) || [];
  const selectedDateLabel = selectedDate.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });

  const savePreferences = (nextView: CalendarView, nextColors: Record<string, string>) => {
    try {
      window.localStorage.setItem(`moxie-calendar-${userId}`, JSON.stringify({ view: nextView, eventColors: nextColors }));
      setStorageError('');
    } catch {
      setStorageError('Could not save calendar preferences. Changes will be lost when this page closes.');
    }
  };
  const changeView = (nextView: CalendarView) => {
    setView(nextView);
    savePreferences(nextView, eventColors);
  };
  const setEventColor = (signupId: string, color: string) => {
    const nextColors = { ...eventColors };
    if (color) nextColors[signupId] = color;
    else delete nextColors[signupId];
    setEventColors(nextColors);
    savePreferences(view, nextColors);
  };
  const movePeriod = (amount: number) => {
    const nextDate = view === 'month'
      ? new Date(selectedDate.getFullYear(), selectedDate.getMonth() + amount, 1)
      : new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + amount * (view === 'week' ? 7 : 1));
    setSelectedDate(nextDate);
  };
  const goToToday = () => {
    const now = new Date();
    setSelectedDate(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  };
  const periodLabel = view === 'month'
    ? selectedDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : view === 'day'
      ? selectedDateLabel
      : `${days[0].date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <section className="calendar-page">
      <header className="calendar-page-heading">
        <div>
          <div className="eyebrow">YOUR COMMITMENTS</div>
          <h1>My Calendar</h1>
          <p>Your signed-up opportunities, arranged by date.</p>
        </div>
        <button className="outline-btn" type="button" onClick={onBrowse}>
          Find opportunities <ArrowRight size={15}/>
        </button>
      </header>

      <div className="calendar-panel">
        <div className="calendar-toolbar">
          <div className="calendar-month-label">
            <CalendarDays size={20}/>
            <h2>{periodLabel}</h2>
          </div>
          <div className="calendar-navigation">
            <button type="button" className="calendar-nav-button" aria-label={`Previous ${view}`} onClick={() => movePeriod(-1)}>
              <ChevronLeft size={18}/>
            </button>
            <button type="button" className="outline-btn calendar-today" onClick={goToToday}>Today</button>
            <button type="button" className="calendar-nav-button" aria-label={`Next ${view}`} onClick={() => movePeriod(1)}>
              <ChevronRight size={18}/>
            </button>
          </div>
          <div className="calendar-view-switch" role="group" aria-label="Calendar view">
            {(['month', 'week', 'day'] as const).map(option => (
              <button type="button" key={option} aria-pressed={view === option} className={view === option ? 'active' : ''} onClick={() => changeView(option)}>
                {option[0].toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className={`calendar-grid calendar-grid-${view}`} role="grid" aria-label={`${view} calendar`}>
          {(view === 'day' ? [days[0].date.toLocaleDateString(undefined, { weekday: 'short' })] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map(day => (
            <div className="calendar-weekday" role="columnheader" key={day}>{day}</div>
          ))}
          {days.map(day => {
            const dateEvents = eventsByDate.get(day.key) || [];
            const selected = day.key === selectedDateKey;
            return (
              <div
                role="gridcell"
                aria-label={`${day.date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}, ${dateEvents.length} events`}
                aria-selected={selected}
                className={`calendar-day${day.inCurrentMonth ? '' : ' outside-month'}${day.key === today ? ' today' : ''}${selected ? ' selected' : ''}`}
                key={day.key}
              >
                <button type="button" className="calendar-day-number" aria-label={`Select ${day.date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`} aria-pressed={selected} onClick={() => setSelectedDate(day.date)}>
                  {day.date.getDate()}
                </button>
                <span className="calendar-day-events">
                  {dateEvents.slice(0, 2).map(event => (
                    <button type="button" className="calendar-event-chip" key={event.$id} aria-label={`View details for ${event.opportunity?.title || 'volunteer opportunity'}`} style={eventColors[event.$id] ? { backgroundColor: eventColors[event.$id], color: readableTextColor(eventColors[event.$id]) } : undefined} onClick={() => onOpenOpportunity(event.opportunity)}>
                      {event.opportunity?.title || 'Volunteer opportunity'}
                    </button>
                  ))}
                  {dateEvents.length > 2 && <button type="button" className="calendar-more-events" onClick={() => setSelectedDate(day.date)}>+{dateEvents.length - 2} more</button>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <section className="calendar-agenda" aria-live="polite">
        <div className="calendar-agenda-heading">
          <div>
            <div className="eyebrow">ALL-DAY EVENTS</div>
            <h2>{selectedDateLabel}</h2>
          </div>
          <span className="calendar-event-count">{selectedEvents.length} {selectedEvents.length === 1 ? 'event' : 'events'}</span>
        </div>
        {selectedEvents.length ? (
          <div className="calendar-agenda-list">
            {selectedEvents.map(event => (
              <article className="calendar-agenda-event" key={event.$id}>
                <div className="calendar-event-marker" style={eventColors[event.$id] ? { backgroundColor: eventColors[event.$id] } : undefined}/>
                <div className="calendar-agenda-copy">
                  <h3><button type="button" className="calendar-event-title" onClick={() => onOpenOpportunity(event.opportunity)}>{event.opportunity?.title || 'Volunteer opportunity'}</button></h3>
                  <span><MapPin size={14}/>{event.opportunity?.city || event.opportunity?.location || 'Location to be announced'}</span>
                  <small className="status-pill">{event.status || 'registered'}</small>
                  <div className="calendar-color-control">
                    <span>Event color</span>
                    <input type="color" aria-label={`Color for ${event.opportunity?.title || 'volunteer opportunity'}`} value={eventColors[event.$id] || '#6c4b78'} onChange={change => setEventColor(event.$id, change.target.value)}/>
                    <button type="button" className="text-btn" onClick={() => setEventColor(event.$id, '')}>Reset</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="calendar-no-events">
            <p>No events on this day.</p>
            {undatedCount > 0 && <p>{undatedCount} of your signups {undatedCount === 1 ? 'has' : 'have'} no event date yet and won’t appear on the calendar.</p>}
            <button className="text-btn" type="button" onClick={onBrowse}>Browse opportunities <ArrowRight size={15}/></button>
          </div>
        )}
      </section>
      {storageError && <p className="calendar-storage-error" role="status">{storageError}</p>}
    </section>
  );
}
