import { BookOpen, CalendarDays, ChartNoAxesCombined } from 'lucide-react';
import { AsyncState } from '@/components/AsyncState';
import { vi } from '@/lib/i18n/vi';

export function Journal() {
  return (
    <>
      <section className="journal-greeting">
        <p className="eyebrow">
          <span />
          {vi.smallSteps}
        </p>
        <h2>{vi.journalGreeting}</h2>
        <p>{vi.journalIntro}</p>
      </section>
      <div className="journal-workspace">
        <section className="workspace-panel calendar-panel">
          <div className="panel-heading">
            <CalendarDays aria-hidden="true" size={20} />
            <h2>{vi.yourCalendar}</h2>
          </div>
          <AsyncState
            kind="empty"
            title={vi.emptyCalendar}
            description={vi.emptyCalendarDescription}
          />
        </section>
        <section className="workspace-panel day-panel">
          <div className="panel-heading">
            <BookOpen aria-hidden="true" size={20} />
            <h2>{vi.dailyEntries}</h2>
          </div>
          <AsyncState
            kind="empty"
            title={vi.emptyJournal}
            description={vi.emptyJournalDescription}
          />
        </section>
        <section className="workspace-panel overview-panel">
          <div className="panel-heading">
            <ChartNoAxesCombined aria-hidden="true" size={20} />
            <h2>{vi.overview}</h2>
          </div>
          <AsyncState
            kind="empty"
            title={vi.startWithFirstEntry}
            description={vi.overviewEmptyDescription}
          />
        </section>
      </div>
    </>
  );
}
