import { BrandMark } from '@/components/BrandMark';
import { ArrowRight, BookOpen, ChartNoAxesCombined, Wallet } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { vi } from '@/lib/i18n/vi';
import { Button } from '@/components/ui/button';
import type { ReactNode } from 'react';

const icons = [BookOpen, Wallet, ChartNoAxesCombined];
export function Welcome({ children }: { children?: ReactNode }) {
  return (
    <>
      <section className="welcome-hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span />
            {vi.eyebrow}
          </p>
          <h1>
            {vi.heading}
            <br />
            <span>{vi.headingAccent}</span>
          </h1>
          <p className="hero-description">{vi.intro}</p>
          {children ?? (
            <Button asChild className="primary-action">
              <Link to="/login">
                {vi.start}
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          )}
          <p className="private-note">{vi.privateNote}</p>
        </div>
        <div className="journal-art" aria-hidden="true">
          <div className="journal-shadow" />
          <div className="journal-cover">
            <div className="journal-binding" />
            <span className="journal-monogram">
              <BrandMark />
            </span>
            <div className="journal-title">{vi.journalTitle}</div>
            <div className="journal-rule" />
            <span className="journal-caption">{vi.journalCaption}</span>
          </div>
          <div className="art-leaf leaf-one" />
          <div className="art-leaf leaf-two" />
          <span className="art-spark spark-one">✧</span>
          <span className="art-spark spark-two">✧</span>
        </div>
      </section>
      <section className="journey-section" aria-labelledby="journey-title">
        <h2 id="journey-title">{vi.journey}</h2>
        <div className="journey-grid">
          {vi.steps.map((step, index) => {
            const Icon = icons[index] ?? BookOpen;
            return (
              <article className="journey-item" key={step.number}>
                <div className="journey-kicker">
                  <Icon aria-hidden="true" size={22} />
                  <span>{step.number}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
