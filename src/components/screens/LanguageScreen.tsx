import React from 'react';
import {getUiStrings, LANGUAGE_REGISTRY} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import type {LanguageCode} from '../../types/divtara';

const SAMPLE_LINES: Record<LanguageCode, string> = {
  en: '“Your Moon sign is Pisces · Current life period: Venus, until May 2027.”',
  hinglish: '“Aapka Moon sign Pisces hai · Current life period: Venus, May 2027 tak.”',
  hi: '“आपका Moon sign Pisces है · वर्तमान मुख्य अवधि: Venus, May 2027 तक।”',
};

export const LanguageScreen: React.FC = () => {
  const {state, setLanguage, goScreen, signOutUser} = useAppStore();
  const ui = getUiStrings(state.language);
  const activeEntries = LANGUAGE_REGISTRY.filter((entry) => entry.enabled);
  const upcomingEntries = LANGUAGE_REGISTRY.filter((entry) => !entry.enabled);

  return (
    <div className="flow flow-step" data-testid="language-screen">
      <div className="flow-inner">
        <div className="sth">
          <div className="stxt">{ui.langStepEyebrow}</div>
        </div>

        <div className="flow-pad">
          <h1 className="big" style={{fontSize: '25px'}}>
            {ui.langScreenTitle}
          </h1>
          <p className="cs">{ui.langScreenSub}</p>

          <div style={{display: 'grid', gap: '10px', marginTop: '18px'}}>
            {activeEntries.map((entry) => {
              const code = entry.code as LanguageCode;
              const selected = state.language === code;
              return (
                <button
                  key={entry.code}
                  type="button"
                  data-testid={`lang-option-${code}`}
                  aria-pressed={selected}
                  onClick={() => setLanguage(code)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    margin: 0,
                    cursor: 'pointer',
                    border: selected ? '2px solid var(--gold)' : '1px solid var(--line)',
                    background: selected ? 'var(--gold-soft)' : '#fff',
                    padding: '14px 16px',
                    display: 'grid',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <span style={{fontSize: '16px', fontWeight: 700, color: 'var(--ink)'}}>
                      {entry.nativeLabel}
                    </span>
                    {selected && <span className="chip ok">Selected</span>}
                  </div>
                  <div style={{fontSize: '13px', color: 'var(--mut)'}}>{entry.description}</div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--ink)',
                      marginTop: '4px',
                      opacity: 0.82,
                    }}
                  >
                    {SAMPLE_LINES[code]}
                  </div>
                </button>
              );
            })}
          </div>

          {upcomingEntries.length > 0 && (
            <p className="cs" style={{fontSize: '12px', marginTop: '14px'}}>
              {ui.langMoreSoon} ({upcomingEntries.map((e) => e.nativeLabel).join(' · ')})
            </p>
          )}
        </div>

        <div className="fixed">
          <button
            type="button"
            className="btn gold"
            data-testid="lang-continue-btn"
            onClick={() => goScreen('consent')}
          >
            {ui.langContinue}
          </button>
          <button
            type="button"
            className="back"
            style={{justifySelf: 'center'}}
            onClick={() => void signOutUser()}
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};
