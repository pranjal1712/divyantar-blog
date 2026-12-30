import React, {useEffect, useState} from 'react';
import {getRatingLabel, getUiStrings} from '../lib/i18n';
import {useAppStore} from '../store/useAppStore';
import type {ReportFeedbackRating, ReportFeedbackSection} from '../types/divtara';

interface SectionRealityCheckProps {
  section: ReportFeedbackSection;
  label?: string;
}

const RATING_VALUES: readonly ReportFeedbackRating[] = ['accurate', 'partly', 'not_really'];

export const SectionRealityCheck: React.FC<SectionRealityCheckProps> = ({section, label}) => {
  const {state, submitSectionFeedback} = useAppStore();
  const ui = getUiStrings(state.language);
  const saved = state.reportFeedback[section];

  const [selected, setSelected] = useState<ReportFeedbackRating | null>(saved?.rating ?? null);
  const [comment, setComment] = useState(saved?.comment ?? '');
  const [editing, setEditing] = useState(!saved);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saved) {
      setSelected(saved.rating);
      setComment(saved.comment);
      setEditing(false);
    }
  }, [saved?.id, saved?.rating, saved?.comment]);

  if (!state.pack) return null;

  const handleSave = async () => {
    if (!selected || saving) return;
    setSaving(true);
    const res = await submitSectionFeedback(section, selected, comment);
    setSaving(false);
    if (res.ok) {
      setEditing(false);
    }
  };

  if (saved && !editing) {
    return (
      <div
        data-testid={`reality-check-${section}`}
        style={{
          marginTop: '12px',
          paddingTop: '10px',
          borderTop: '1px solid var(--line)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '12.5px',
          color: 'var(--mut)',
        }}
      >
        <span>
          {ui.ratingSaved}: <b style={{color: 'var(--ink)'}}>{getRatingLabel(saved.rating, state.language)}</b>
          {saved.comment ? ` — “${saved.comment}”` : ''}
        </span>
        <button
          type="button"
          className="lnk"
          style={{margin: 0, fontSize: '12px'}}
          onClick={() => setEditing(true)}
        >
          Update
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid={`reality-check-${section}`}
      style={{
        marginTop: '12px',
        paddingTop: '10px',
        borderTop: '1px solid var(--line)',
      }}
    >
      <div style={{fontSize: '12.5px', fontWeight: 600, color: 'var(--ink)'}}>
        {label ?? ui.ratingPrompt}
      </div>

      <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px'}}>
        {RATING_VALUES.map((val) => {
          const active = selected === val;
          return (
            <button
              key={val}
              type="button"
              aria-pressed={active}
              onClick={() => setSelected(val)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                fontSize: '12.5px',
                fontWeight: active ? 600 : 500,
                border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                background: active ? 'var(--ink)' : '#fff',
                color: active ? '#fff' : 'var(--ink)',
                cursor: 'pointer',
              }}
            >
              {getRatingLabel(val, state.language)}
            </button>
          );
        })}
      </div>

      {selected && (
        <div style={{marginTop: '8px', display: 'grid', gap: '8px'}}>
          <input
            type="text"
            className="in"
            maxLength={300}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={ui.ratingCommentPlaceholder}
            style={{fontSize: '13px', padding: '8px 10px'}}
          />
          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'}}>
            <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
              {comment.length}/300
            </span>
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => void handleSave()}
              style={{
                minHeight: '36px',
                padding: '6px 14px',
                width: 'auto',
                fontSize: '13px',
              }}
            >
              {saving ? 'Saving…' : ui.ratingSend}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
