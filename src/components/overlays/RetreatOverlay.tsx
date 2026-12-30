import React, {useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {getFirstName} from '../../lib/homeProfileHelpers';
import {useAppStore} from '../../store/useAppStore';
import type {RetreatApiResponse} from '../../types/divtara';

export const RetreatOverlay: React.FC = () => {
  const {state, closeOverlay, showToast} = useAppStore();
  const [data, setData] = useState<RetreatApiResponse | null>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .getRetreat(state.name)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.name]);

  const duration = data?.voiceNoteDuration ?? 14;

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setElapsed((prev) => {
        const next = prev + 0.25;
        if (next >= duration) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [playing, duration]);

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
    } else {
      if (elapsed >= duration) setElapsed(0);
      setPlaying(true);
    }
  };

  const remainingSeconds = Math.max(0, duration - Math.floor(elapsed));
  const timeDisplay = `0:${remainingSeconds < 10 ? '0' : ''}${remainingSeconds}`;

  const captionText = () => {
    if (!data || (!playing && elapsed === 0)) {
      return 'Voice note from your Divyantar guide. Tap play.';
    }
    let activeLine = '…';
    data.voiceCaptions.forEach((line) => {
      if (elapsed >= line.at) activeLine = line.text;
    });
    return activeLine;
  };

  const displayName = getFirstName(state.name, 'Friend');

  return (
    <>
      <div className="sun">
        <svg viewBox="0 0 400 150" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="280" cy="86" r="34" fill="#F7D9A8" />
          <path
            d="M0 100 C80 70 150 96 220 80 C290 66 340 90 400 76 V150 H0Z"
            fill="#5B6482"
            opacity=".7"
          />
          <path
            d="M0 120 C90 98 170 120 260 108 C320 100 370 114 400 108 V150 H0Z"
            fill="#151D45"
          />
        </svg>
        <div className="ovtop" style={{position: 'absolute', left: 0, right: 0, top: 0}}>
          <button
            type="button"
            className="back dv-back-btn"
            style={{color: '#FBF5E6'}}
            onClick={closeOverlay}
            aria-label="Back"
          >
            <span aria-hidden="true">←</span>
            <span>Back</span>
          </button>
          <span />
          <span />
        </div>
      </div>

      {data && (
        <>
          <div className="sec">
            <div>
              <div className="lbl2" style={{color: '#C2653F'}}>
                {data.eyebrow}
              </div>
              <h1 className="big" style={{fontSize: '25px', marginTop: '4px'}}>
                {data.titlePrefix}, {displayName}
              </h1>
            </div>

            <div className="card">
              <div style={{display: 'flex', gap: '12px', alignItems: 'center'}}>
                <button
                  type="button"
                  className="play"
                  aria-label={playing ? 'Pause voice note' : 'Play voice note from your guide'}
                  onClick={togglePlay}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {playing ? (
                      <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
                    ) : (
                      <path d="M8 5v14l11-7z" />
                    )}
                  </svg>
                </button>
                <div className="wf">
                  {data.voiceBars.map((h, idx) => (
                    <i
                      key={idx}
                      className={idx / data.voiceBars.length < elapsed / duration ? 'p' : ''}
                      style={{height: `${h}px`}}
                    />
                  ))}
                </div>
                <span className="cs" style={{margin: 0}}>
                  {timeDisplay}
                </span>
              </div>
              <p
                className="cs"
                style={{color: 'var(--ink)', minHeight: '44px', marginTop: '10px'}}
              >
                {captionText()}
              </p>
            </div>

            <div className="card">
              <div className="ct">{data.retreatName}</div>
              <div className="cs">{data.description}</div>
            </div>
          </div>

          <div className="fixed">
            <button
              type="button"
              className="btn"
              onClick={() => showToast('Interest noted. Your guide will share dates inside the app.')}
            >
              Express interest
            </button>
            <button
              type="button"
              className="btn line"
              onClick={() => showToast('Message sent to your Divyantar guide')}
            >
              Ask your guide first
            </button>
          </div>
        </>
      )}
    </>
  );
};
