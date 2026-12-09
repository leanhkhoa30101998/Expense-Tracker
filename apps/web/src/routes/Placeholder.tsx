import { BookOpen } from 'lucide-react';
import { vi } from '@/lib/i18n/vi';

export function Placeholder({ title, description }: { title: string; description: string }) {
  return (
    <section className="empty-page">
      <div className="empty-icon">
        <BookOpen aria-hidden="true" />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      <span className="empty-note">{vi.comingSoon}</span>
    </section>
  );
}
