import React, {useMemo, useState} from 'react';
import {getPillarShortTag} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';

function toggleChipSelection(
  current: string[],
  label: string,
  exclusiveOptions: string[] = []
): string[] {
  const lowerExclusive = new Set(exclusiveOptions.map((o) => o.toLowerCase()));
  const isExclusive = lowerExclusive.has(label.toLowerCase());
  const exists = current.some((item) => item.toLowerCase() === label.toLowerCase());

  if (exists) {
    return current.filter((item) => item.toLowerCase() !== label.toLowerCase());
  }
  if (isExclusive) {
    return [label];
  }
  return [
    ...current.filter((item) => !lowerExclusive.has(item.toLowerCase())),
    label,
  ];
}

export const ContextScreen: React.FC = () => {
  const {
    state,
    setContextOption,
    setNote,
    goScreen,
    saveMultiIntakeSelection,
  } = useAppStore();
  const questions = state.onboarding?.contextQuestions[state.sit] ?? [];
  const selected = state.ctx[state.sit] ?? [-1, -1, -1];

  const totalSteps = questions.length + 1; // 1 question per screen + final optional note
  const [stepIdx, setStepIdx] = useState(0);
  const [multiDraftByField, setMultiDraftByField] = useState<Record<string, string[]>>({
    income_sources: state.incomeSources,
    dependents: state.dependents,
    biggest_worries: state.biggestWorries,
  });

  const safeIdx = Math.min(stepIdx, Math.max(0, totalSteps - 1));
  const progressPct = Math.round(((safeIdx + 1) / Math.max(1, totalSteps)) * 100);
  const currentQuestion = useMemo(() => {
    const raw = safeIdx < questions.length ? questions[safeIdx] : null;
    if (!raw) return null;
    const seen = new Set<string>();
    const dedupedOptions = raw.options.filter((opt) => {
      const key = opt.label.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return {...raw, options: dedupedOptions};
  }, [questions, safeIdx]);

  const currentMultiSelected = useMemo(() => {
    if (!currentQuestion?.multiSelect) return [];
    const fieldKey = currentQuestion.fieldKey || `q_${safeIdx}`;
    const existing = multiDraftByField[fieldKey];
    if (Array.isArray(existing)) return existing;
    return [];
  }, [currentQuestion, multiDraftByField, safeIdx]);

  const handleToggleMulti = (_optionIndex: number, label: string) => {
    if (!currentQuestion) return;
    const fieldKey = currentQuestion.fieldKey || `q_${safeIdx}`;
    const nextLabels = toggleChipSelection(
      currentMultiSelected,
      label,
      currentQuestion.exclusiveOptions ?? []
    );
    setMultiDraftByField((prev) => ({...prev, [fieldKey]: nextLabels}));

    // Keep legacy single index aligned with first selected option (or -1 if none selected)
    if (nextLabels.length > 0) {
      const firstIdx = currentQuestion.options.findIndex(
        (opt) => opt.label.toLowerCase() === nextLabels[0].toLowerCase()
      );
      setContextOption(safeIdx, firstIdx >= 0 ? firstIdx : -1);
    } else {
      setContextOption(safeIdx, -1);
    }
  };

  const handleNext = () => {
    if (currentQuestion?.multiSelect) {
      const fieldKey = currentQuestion.fieldKey || `q_${safeIdx}`;
      const chosenLabels = multiDraftByField[fieldKey] ?? currentMultiSelected;
      const chosenIndices = chosenLabels
        .map((lbl) =>
          currentQuestion.options.findIndex(
            (opt) => opt.label.toLowerCase() === lbl.toLowerCase()
          )
        )
        .filter((idx) => idx >= 0);

      const prevMultiRows = state.contextMultiAnswers[state.sit] ?? [[], [], []];
      const nextMultiRows = prevMultiRows.map((row) => row.slice());
      nextMultiRows[safeIdx] = chosenIndices;

      void saveMultiIntakeSelection({
        ...(fieldKey === 'income_sources' ? {incomeSources: chosenLabels} : {}),
        ...(fieldKey === 'dependents' ? {dependents: chosenLabels} : {}),
        ...(fieldKey === 'biggest_worries' ? {biggestWorries: chosenLabels} : {}),
        contextMultiAnswers: {[state.sit]: nextMultiRows},
      });
    }

    if (safeIdx < totalSteps - 1) {
      setStepIdx((prev) => prev + 1);
    } else {
      goScreen('intake');
    }
  };

  const handleBack = () => {
    if (safeIdx > 0) {
      setStepIdx((prev) => prev - 1);
    } else {
      goScreen('situation');
    }
  };

  return (
    <div className="flow flow-step" data-testid="onboarding-context-stepped">
      <div className="flow-inner">
        <div className="sth">
          <div className="prog" aria-label={`Context progress ${progressPct}%`}>
            <i style={{width: `${progressPct}%`}} />
          </div>
          <div className="stxt tnum">
            {getPillarShortTag(state.primaryFocus, state.language)} · Question {safeIdx + 1} of{' '}
            {totalSteps}
          </div>
        </div>

        <div className="flow-pad" style={{display: 'grid', gap: '16px', alignContent: 'start'}}>
          {currentQuestion ? (
            <div>
              <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                {currentQuestion.label}
              </h1>
              <p className="cs" style={{marginTop: '6px'}}>
                {currentQuestion.multiSelect
                  ? currentQuestion.exclusiveOptions && currentQuestion.exclusiveOptions.length > 0
                    ? `Pick all that apply (${currentQuestion.exclusiveOptions[0]} clears other choices).`
                    : 'Pick all that apply, then tap Continue.'
                  : 'Tap the choice closest to your real life right now.'}
              </p>

              <div
                style={{
                  display: currentQuestion.multiSelect ? 'flex' : 'grid',
                  flexWrap: currentQuestion.multiSelect ? 'wrap' : undefined,
                  gap: '8px',
                  marginTop: '16px',
                }}
              >
                {currentQuestion.options.map((opt, oi) => {
                  const active = currentQuestion.multiSelect
                    ? currentMultiSelected.some(
                        (item) => item.toLowerCase() === opt.label.toLowerCase()
                      )
                    : selected[safeIdx] === oi;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        currentQuestion.multiSelect
                          ? handleToggleMulti(oi, opt.label)
                          : setContextOption(safeIdx, oi)
                      }
                      style={{
                        minHeight: '48px',
                        padding: '11px 15px',
                        borderRadius: '12px',
                        textAlign: 'left',
                        border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                        background: active ? 'var(--gold-soft)' : 'var(--card)',
                        color: 'var(--ink)',
                        fontSize: '15px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {active && currentQuestion.multiSelect ? `✓ ${opt.label}` : opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                Anything else we should know?
              </h1>
              <p className="cs" style={{marginTop: '6px'}}>
                Optional — e.g. a move, upcoming milestone, or constraint.
              </p>
              <div className="fld" style={{marginTop: '16px'}}>
                <label htmlFor="f-note">Short note (optional)</label>
                <input
                  className="inp"
                  id="f-note"
                  value={state.note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={90}
                  placeholder="e.g. Moving to Pune next year"
                  style={{minHeight: '50px', fontSize: '16px'}}
                />
              </div>
            </div>
          )}
        </div>

        <div className="fixed">
          <button
            type="button"
            className="btn gold"
            style={{minHeight: '50px'}}
            onClick={handleNext}
          >
            {safeIdx < totalSteps - 1
              ? currentQuestion?.multiSelect
                ? 'Continue →'
                : 'Next →'
              : 'Continue to final specifics →'}
          </button>
          <button
            type="button"
            className="back"
            style={{justifySelf: 'center', minHeight: '40px'}}
            onClick={handleBack}
          >
            Back
          </button>
        </div>
      </div>
    </div>
  );
};
