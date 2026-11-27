import { Link } from 'react-router-dom';

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <section className="card page-stack">
      <h1 className="page-title">{title}</h1>
      <p className="page-subtitle">{description}</p>
      <p className="muted">
        Scheduled for W8 (history &amp; replay, Duval Triangle SVG &amp; IEC ratios, what-if load
        simulator). Live telemetry and alerts are active in the Overview and Alerts views.
      </p>
      <div>
        <Link to="/" className="btn">
          Back to Overview
        </Link>
      </div>
    </section>
  );
}
