import React, {useState} from 'react';
import {PLAIN_TERM_GLOSSARY} from '../lib/plainLanguage';

interface PlainTermExplainerProps {
  termKey: keyof typeof PLAIN_TERM_GLOSSARY;
  label?: string;
}

/**
 * Calm inline (i) explainer for plain-language astro terms so everyday users
 * immediately understand "your current life period" or "this month's planet movement"
 * without astrology jargon.
 */
export const PlainTermExplainer: React.FC<PlainTermExplainerProps> = ({termKey, label}) => {
  const [open, setOpen] = useState(false);
  const entry = PLAIN_TERM_GLOSSARY[termKey];
  if (!entry) return null;

  return (
    <span style={{display: 'inline-flex', flexDirection: 'column', verticalAlign: 'baseline'}}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`What does ${label || entry.plainLabel} mean?`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          background: 'transparent',
          border: 'none',
          padding: '4px 2px',
          minHeight: '30px',
          color: 'var(--p-dharma)',
          fontSize: 'inherit',
          fontWeight: 600,
          cursor: 'pointer',
          textDecoration: 'underline',
          textDecorationStyle: 'dotted',
          textUnderlineOffset: '3px',
        }}
      >
        <span>{label || entry.plainLabel}</span>
        <span
          aria-hidden="true"
          style={{
            display: 'inline-grid',
            placeItems: 'center',
            width: '16px',
            height: '16px',
            borderRadius: '50%',
            border: '1px solid currentColor',
            fontSize: '10px',
            fontWeight: 700,
            lineHeight: 1,
            textDecoration: 'none',
          }}
        >
          i
        </span>
      </button>
      {open && (
        <span
          role="note"
          data-testid={`plain-term-note-${termKey}`}
          style={{
            display: 'block',
            marginTop: '6px',
            marginBottom: '4px',
            padding: '8px 10px',
            borderRadius: '10px',
            background: 'var(--soft)',
            border: '1px solid var(--line)',
            color: 'var(--ink)',
            fontSize: '12px',
            fontWeight: 400,
            lineHeight: 1.45,
          }}
        >
          <strong style={{fontWeight: 600}}>{entry.plainLabel}</strong>
          <span style={{color: 'var(--mut)'}}> ({entry.astroTerm}): </span>
          {entry.explanation}
        </span>
      )}
    </span>
  );
};
