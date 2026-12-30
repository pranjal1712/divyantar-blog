import React, {useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {getUiStrings} from '../../lib/i18n';
import {resolveTimeAwareBestWindow} from '../../lib/istTime';
import {getFirstName} from '../../lib/homeProfileHelpers';
import {useAppStore} from '../../store/useAppStore';
import {MOOD_OPTIONS, type DailyNotePayload, type MoodLabel} from '../../types/divtara';
import {Icon} from '../SvgSprites';
import {WeekRow} from '../WeekRow';
import {OverlayTopBar} from './OverlayTopBar';

const MOOD_EMOJI: Record<MoodLabel, string> = {
  Calm: '🌿',
  Okay: '🙂',
  Stretched: '🌊',
  Low: '🌧️',
  Hopeful: '☀️',
};

export const TodayNoteOverlay: React.FC = () => {
  const {
    state,
    currentStreak,
    shouldShowPushOptIn,
    submitDailyMood,
    rateDailyNote,
    completeTodayNote,
    closeTodayNote,
    openOverlay,
    enableDailyPushNotifications,
    dismissDailyPushPrompt,
    showToast,
  } = useAppStore();

  const [fallbackData, setFallbackData] = useState<DailyNotePayload | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);
  const [noteComment, setNoteComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);

  const sitCtx = state.ctx[state.sit] ?? [0, 0, 0];
  const ctxKey = sitCtx.join(',');

  useEffect(() => {
    if (state.dailyStatus?.todayNote) return;
    let active = true;
    api
      .getToday({
        situation: state.sit,
        ctx: sitCtx,
        mood: state.today.mood,
      })
      .then((res) => {
        if (active) setFallbackData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.sit, ctxKey, state.today.mood, state.dailyStatus?.todayNote]);

  const handleEnablePush = async () => {
    setEnablingPush(true);
    await enableDailyPushNotifications();
    setEnablingPush(false);
  };

  const pushOptInCard = shouldShowPushOptIn ? (
    <div className="card" style={{textAlign: 'left', borderColor: 'var(--gold)'}}>
      <div style={{display: 'flex', gap: '12px', alignItems: 'flex-start'}}>
        <span
          className="ib"
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '11px',
            background: 'var(--soft)',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          <Icon name="bell" />
        </span>
        <div style={{flex: 1}}>
          <div className="ct" style={{fontSize: '14.5px'}}>
            Want a gentle 8:00 AM reminder?
          </div>
          <div className="cs" style={{marginTop: '2px'}}>
            One calm nudge when your daily note is ready. No spam, turn off any time.
          </div>
          <div style={{display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap'}}>
            <button
              type="button"
              className="chip g"
              disabled={enablingPush}
              onClick={handleEnablePush}
              style={{padding: '8px 14px', cursor: 'pointer'}}
            >
              {enablingPush ? 'Enabling…' : 'Remind me at 8 AM'}
            </button>
            <button
              type="button"
              className="chip"
              onClick={dismissDailyPushPrompt}
              style={{padding: '8px 14px', cursor: 'pointer'}}
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  const ui = getUiStrings(state.language);
  const displayName = getFirstName(state.name, 'Friend');
  const stage = state.today.stage;
  const note = state.dailyStatus?.todayNote ?? null;
  const savedMood = state.dailyStatus?.todayMood?.mood ?? null;
  const weekDots = state.dailyStatus?.weekDots ?? null;
  const timingUnlocked = Boolean(state.dailyStatus?.timingCheckUnlocked || currentStreak >= 7);
  const progressCount = Math.min(7, currentStreak);
  const daysLeft = Math.max(0, 7 - progressCount);

  const [readMore, setReadMore] = useState(false);
  const noteCardRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!state.dailyNoteLoading && (note || fallbackData) && noteCardRef.current) {
      if (typeof noteCardRef.current.scrollIntoView === 'function') {
        noteCardRef.current.scrollIntoView({behavior: 'smooth', block: 'start'});
      }
    }
  }, [state.dailyNoteLoading, note, fallbackData]);

  if (state.dailyNoteLoading && !note && !fallbackData) {
    return (
      <>
        <OverlayTopBar title={ui.dailyNoteTitle} />
        <div className="sec" style={{marginTop: '24px'}}>
          <div
            className="card"
            role="status"
            aria-live="polite"
            style={{display: 'flex', alignItems: 'center', gap: '12px', padding: '16px'}}
          >
            <div className="spin" style={{width: '20px', height: '20px', borderWidth: '2px', flexShrink: 0}} />
            <div>
              <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)'}}>
                {ui.divyantarThinking}
              </div>
              <div style={{fontSize: '12.5px', color: 'var(--mut)', marginTop: '2px'}}>
                {ui.dailyNoteLoading}
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  const title = note?.title || fallbackData?.line || 'Take today one clear step at a time';
  const bodyLines =
    note?.body && note.body.length > 0
      ? note.body
      : fallbackData?.ins
        ? [fallbackData.ins]
        : ['Notice what feels steady today before making any big push.'];
  const action = note?.action || fallbackData?.act || 'Pick one small task and finish it calmly.';
  const reflectionQuestion =
    note?.reflectionQuestion || 'What is one small step that would make tonight feel lighter?';
  const rawGoodHour = note?.goodHour || fallbackData?.hour || '10:30 – 11:45 AM';
  const resolvedGoodHour = resolveTimeAwareBestWindow({
    todayBestHour: rawGoodHour,
    todayWeekday: state.compassState?.dailyGuidance?.weekday || 'Today',
    tomorrowBestHour: rawGoodHour,
    tomorrowWeekday: state.language === 'hi' ? 'कल' : 'Tomorrow',
    language: state.language,
  });
  const goodHour = resolvedGoodHour.windowText;
  const goodHourLabel =
    note?.goodHourLabel || fallbackData?.hl || 'Best for a calm conversation';
  const dateLabel = note?.dateLabel || state.dailyStatus?.todayDateLabel || fallbackData?.dateLabel || 'Today';

  const shortNote = bodyLines[0]?.split(/\s+/).slice(0, 40).join(' ') ?? '';
  const hasMoreLines = bodyLines.length > 1 || (bodyLines[0]?.split(/\s+/).length ?? 0) > 40;

  if (stage !== 3) {
    return (
      <>
        <OverlayTopBar title={ui.dailyNoteTitle} />
        <div ref={noteCardRef} className="sec" style={{marginTop: '14px'}}>
          <div className="card" style={{display: 'grid', gap: '10px'}}>
            <div className="tnum" style={{fontSize: '12px', color: 'var(--mut)'}}>
              {dateLabel} · {ui.todayBestHour}: {goodHour}
            </div>
            <div className="big" style={{fontSize: '22px', margin: 0}}>
              {title}
            </div>
            <div className="cs" style={{margin: 0, color: 'var(--ink)'}}>
              {shortNote}
            </div>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--bg)',
                border: '1px solid var(--line)',
                fontSize: '13.5px',
                color: 'var(--ink)',
              }}
            >
              <span style={{fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--mut)', display: 'block', marginBottom: '2px'}}>
                {ui.dailyActionLabel}
              </span>
              {action}
            </div>
            <div style={{fontSize: '12.5px', color: 'var(--mut)'}}>
              <b style={{color: 'var(--ink)'}}>{ui.dailyNoteGoodHour}:</b> {goodHour} ({goodHourLabel})
            </div>
            {(hasMoreLines || reflectionQuestion) && (
              <div>
                <button
                  type="button"
                  className="lnk"
                  aria-expanded={readMore}
                  onClick={() => setReadMore((v) => !v)}
                  style={{fontSize: '12.5px', minHeight: '36px'}}
                >
                  {readMore ? ui.dailyNoteShowLess : ui.dailyNoteReadMore}
                </button>
                {readMore && (
                  <div style={{marginTop: '8px', padding: '10px 12px', borderRadius: '10px', background: 'var(--soft)', display: 'grid', gap: '8px', fontSize: '13px', color: 'var(--ink)'}}>
                    {bodyLines.map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                    <div style={{borderTop: '1px solid var(--line)', paddingTop: '6px'}}>
                      <b>{ui.dailyReflectionLabel}:</b> {reflectionQuestion}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="card" style={{borderColor: 'var(--gold)'}}>
            <div className="lbl2">{ui.dailyNoteQuickCheckIn}</div>
            <div className="ct" style={{marginTop: '4px'}}>
              {ui.dailyMoodPrompt}
            </div>
            <div className="cs" style={{marginTop: '2px'}}>
              {state.language === 'hi'
                ? 'एक टैप से कल का नोट आपके दिन के अनुसार बेहतर बनता है।'
                : 'One tap helps shape tomorrow’s note.'}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                gap: '8px',
                marginTop: '12px',
              }}
            >
              {MOOD_OPTIONS.map((mood) => {
                const selected = savedMood === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    disabled={state.dailyMoodSaving}
                    aria-pressed={selected}
                    onClick={() => void submitDailyMood(mood)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '10px 4px',
                      borderRadius: '12px',
                      border: selected ? '1.5px solid var(--gold)' : '1px solid var(--line)',
                      background: selected ? 'var(--gold-soft)' : 'var(--bg)',
                      color: 'var(--ink)',
                      fontSize: '12px',
                      fontWeight: selected ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{fontSize: '18px', lineHeight: 1}}>{MOOD_EMOJI[mood]}</span>
                    <span>{mood}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {note && (
            <div className="card">
              <div className="lbl2">Did today’s note match your day?</div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px',
                  marginTop: '10px',
                }}
              >
                {(
                  [
                    {key: 'accurate', label: ui.ratingAccurate},
                    {key: 'partly', label: ui.ratingPartly},
                    {key: 'not_really', label: ui.ratingNotReally},
                  ] as const
                ).map((opt) => {
                  const active = note.userRating === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={ratingBusy}
                      aria-pressed={active}
                      onClick={async () => {
                        setRatingBusy(true);
                        await rateDailyNote(opt.key, noteComment);
                        setRatingBusy(false);
                      }}
                      style={{
                        padding: '9px 6px',
                        borderRadius: '10px',
                        border: active ? '1.5px solid var(--gold)' : '1px solid var(--line)',
                        background: active ? 'var(--gold-soft)' : 'var(--bg)',
                        color: 'var(--ink)',
                        fontSize: '12.5px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {note.userRating && (
                <div style={{display: 'flex', gap: '6px', marginTop: '8px'}}>
                  <input
                    className="inp"
                    type="text"
                    maxLength={240}
                    placeholder="Optional note (what felt spot-on or off?)"
                    value={noteComment}
                    onChange={(e) => setNoteComment(e.target.value)}
                    style={{fontSize: '12.5px', padding: '8px 10px'}}
                  />
                  <button
                    type="button"
                    className="chip g"
                    disabled={ratingBusy || !noteComment.trim()}
                    onClick={async () => {
                      if (!note.userRating) return;
                      setRatingBusy(true);
                      await rateDailyNote(note.userRating, noteComment);
                      setNoteComment('');
                      setRatingBusy(false);
                    }}
                    style={{cursor: 'pointer', padding: '8px 12px'}}
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          )}

          {pushOptInCard}
        </div>

        <div className="fixed">
          <button type="button" className="btn gold" onClick={completeTodayNote}>
            {ui.dailyNoteDoneBtn}
          </button>
          <button
            type="button"
            className="btn line"
            onClick={() => showToast(state.language === 'hi' ? 'आज का नोट सहेजा गया।' : 'Note saved for today.')}
          >
            {ui.dailyNoteShareBtn}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <OverlayTopBar title={ui.dailyNoteTitle} />
      <div className="sec" style={{marginTop: '30px', textAlign: 'center'}}>
        <svg className="okc" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="29" />
          <path d="M19 33l9 9 17-19" />
        </svg>
        <h1 className="big" style={{fontSize: '24px'}}>
          {state.language === 'hi' ? 'आज का नोट पूरा हुआ' : 'Checked in for today'}
        </h1>
        <p className="cs">
          {savedMood ? `${savedMood} · ` : ''}
          {state.language === 'hi'
            ? `कल सुबह 8:00 बजे नया नोट तैयार रहेगा, ${displayName}।`
            : `A fresh note will wait for you tomorrow at 8:00 AM IST, ${displayName}.`}
        </p>
        <div style={{margin: '0 auto', width: '100%', maxWidth: '430px'}}>
          <WeekRow todayDone weekDots={weekDots} />
        </div>

        <div className="card" style={{textAlign: 'left'}}>
          <div className="lbl2">{state.language === 'hi' ? 'कल, सुबह 8:00 बजे' : 'Tomorrow, 8:00 AM'}</div>
          <div className="cs" style={{color: 'var(--ink)'}}>
            {state.language === 'hi'
              ? 'हर सुबह IST समय पर आपके लिए नया दैनिक नोट तैयार रहेगा।'
              : 'A fresh note will wait for you here every morning in IST.'}
          </div>
        </div>

        {pushOptInCard}
      </div>

      <div className="fixed">
        <button type="button" className="btn" onClick={closeTodayNote}>
          {ui.dailyNoteBackHome}
        </button>
      </div>
    </>
  );
};
