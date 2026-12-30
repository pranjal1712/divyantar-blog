import React from 'react';
import type {LanguageCode} from '../types/divtara';

export interface FunnelStepBarProps {
  currentStep: 1 | 2 | 3;
  language?: LanguageCode;
  className?: string;
}

const STEP_LABELS: Record<LanguageCode, [string, string, string]> = {
  en: ['1 Question', '2 Birth details', '3 Get answer'],
  hinglish: ['1 Question', '2 Birth details', '3 Get answer'],
  hi: ['1 सवाल', '2 जन्म विवरण', '3 जवाब पाएं'],
};

export const FunnelStepBar: React.FC<FunnelStepBarProps> = ({
  currentStep,
  language = 'en',
  className = '',
}) => {
  const labels = STEP_LABELS[language] ?? STEP_LABELS.en;
  const pct = currentStep === 1 ? '33%' : currentStep === 2 ? '66%' : '100%';

  return (
    <div
      data-testid="funnel-step-bar"
      data-current-step={currentStep}
      className={className}
      style={{display: 'grid', gap: '8px'}}
    >
      <div
        role="list"
        aria-label={`Step ${currentStep} of 3`}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          fontSize: '11.5px',
          lineHeight: 1.3,
          letterSpacing: '0.01em',
          flexWrap: 'wrap',
        }}
      >
        {labels.map((label, idx) => {
          const stepNum = (idx + 1) as 1 | 2 | 3;
          const isDone = stepNum < currentStep;
          const isActive = stepNum === currentStep;
          return (
            <React.Fragment key={label}>
              <span
                role="listitem"
                aria-current={isActive ? 'step' : undefined}
                data-testid={`funnel-step-${stepNum}`}
                style={{
                  fontWeight: isActive ? 700 : isDone ? 600 : 500,
                  color: isActive ? '#F7B84F' : isDone ? '#6FE3A5' : '#8E92BC',
                  whiteSpace: 'nowrap',
                }}
              >
                {isDone ? `✓ ${label}` : label}
              </span>
              {idx < labels.length - 1 && (
                <span aria-hidden="true" style={{color: 'rgba(185, 187, 221, 0.4)'}}>
                  ·
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <div className="prog" aria-label={`Step ${currentStep} of 3`}>
        <i style={{width: pct}} />
      </div>
    </div>
  );
};
