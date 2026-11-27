import type { MetricId } from '@twin/shared';
import { HelpCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useExplain } from '../context/ExplainContext';

export interface ExplainTriggerProps {
  metricId: MetricId;
  label: string;
  children: ReactNode;
  className?: string;
}

/**
 * Interactive trigger wired onto every twin number to open the Explain drawer
 * for `metricId`.
 */
export function ExplainTrigger({ metricId, label, children, className = '' }: ExplainTriggerProps) {
  const { openExplain, metricId: activeMetricId } = useExplain();
  const isSelected = activeMetricId === metricId;

  return (
    <button
      type="button"
      className={`explain-trigger ${isSelected ? 'explain-trigger--active' : ''} ${className}`.trim()}
      onClick={() => openExplain(metricId)}
      data-metric-id={metricId}
      aria-label={`Explain ${label}`}
      title={`Explain ${label} (${metricId})`}
    >
      <span className="explain-trigger__content">{children}</span>
      <HelpCircle className="explain-trigger__icon" size={14} aria-hidden="true" />
    </button>
  );
}
