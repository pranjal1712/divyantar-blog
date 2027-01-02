import React, {useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {formatLocalizedMonth, formatTemplate, getAppCopy} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import type {ReportApiResponse, ReportKey} from '../../types/divtara';
import {OverlayTopBar} from './OverlayTopBar';

export const ReportOverlay: React.FC<{reportKey: ReportKey}> = ({reportKey}) => {
  const {state} = useAppStore();
  const lang = state.language ?? 'en';
  const copy = getAppCopy(lang);
  const [data, setData] = useState<ReportApiResponse | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setSelectedMonth(null);
    setSelectedDay(null);
    api
      .getReport(reportKey)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reportKey, lang]);

  const getDayLine = () => {
    if (!data?.timingData || selectedDay === null) {
      return copy.reportTapDay;
    }
    const decLabel = `${formatLocalizedMonth(11, lang, 'short')} ${selectedDay}`;
    if (data.timingData.goodDays.includes(selectedDay)) {
      return formatTemplate(copy.reportDayGood, {date: decLabel});
    }
    if (data.timingData.prepareDays.includes(selectedDay)) {
      return formatTemplate(copy.reportDayPrepare, {date: decLabel});
    }
    return formatTemplate(copy.reportDayNeutral, {date: decLabel});
  };

  return (
    <>
      <OverlayTopBar title={data?.title ?? copy.reportFallbackTitle} />
      {data && (
        <>
          <div className="sec">
            <div className="card">
              <div className="ct" style={{fontSize: '18px'}}>
                {data.title}
              </div>
              <div className="cs">{data.description}</div>
              <div className="chips" style={{marginTop: '8px'}}>
                {data.badges.map((badge, idx) => (
                  <span key={badge} className={`chip${idx === 0 ? ' g' : ''}`}>
                    {badge}
                  </span>
                ))}
              </div>
            </div>

            {data.yearData && (
              <div className="card">
                <div className="ct">{data.yearData.rangeLabel}</div>
                <div className="ribbon">
                  {data.yearData.months.map((m, idx) => (
                    <button
                      key={m.code}
                      type="button"
                      style={{height: `${m.height}%`, background: m.color}}
                      aria-label={m.code}
                      aria-pressed={selectedMonth === idx}
                      onClick={() => setSelectedMonth(idx)}
                    />
                  ))}
                </div>
                <div className="mlab">
                  {data.yearData.months.map((m) => (
                    <span key={`${m.code}-l`}>{m.letter}</span>
                  ))}
                </div>
                <p className="cs" style={{minHeight: '40px', color: 'var(--ink)'}}>
                  {selectedMonth !== null
                    ? `${data.yearData.months[selectedMonth].code} · ${data.yearData.months[selectedMonth].note}`
                    : copy.reportTapMonth}
                </p>
                <div className="legend">
                  <span>
                    <i style={{background: 'var(--p-moksha)'}} />
                    {copy.reportLegendReflect}
                  </span>
                  <span>
                    <i style={{background: 'var(--p-swasthya)'}} />
                    {copy.reportLegendBuild}
                  </span>
                  <span>
                    <i style={{background: 'var(--p-artha)'}} />
                    {copy.reportLegendCommit}
                  </span>
                  <span>
                    <i style={{background: 'var(--p-dharma)'}} />
                    {copy.reportLegendMove}
                  </span>
                </div>
              </div>
            )}

            {data.matchData && (
              <div className="card">
                <div style={{height: '130px', position: 'relative'}}>
                  <div
                    style={{
                      position: 'absolute',
                      left: 'calc(50% - 88px)',
                      top: '10px',
                      width: '110px',
                      height: '110px',
                      borderRadius: '50%',
                      border: '1.5px solid var(--p-kama)',
                      background: 'var(--p-kama-bg)',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      left: 'calc(50% - 22px)',
                      top: '10px',
                      width: '110px',
                      height: '110px',
                      borderRadius: '50%',
                      border: '1.5px solid var(--p-dharma)',
                      background: 'var(--p-dharma-bg)',
                    }}
                  />
                </div>
                <div className="ct">{data.matchData.headline}</div>
                <p className="cs">{data.matchData.subtitle}</p>
              </div>
            )}

            {data.timingData && (
              <div className="card">
                <div className="ct">{data.timingData.monthLabel}</div>
                <div className="cal">
                  {copy.reportWeekdays.map((d, idx) => (
                    <span key={`${d}-${idx}`}>{d}</span>
                  ))}
                  {Array.from({length: data.timingData.startOffset}).map((_, idx) => (
                    <button key={`blank-${idx}`} type="button" disabled />
                  ))}
                  {Array.from({length: data.timingData.daysInMonth}, (_, i) => i + 1).map(
                    (day) => {
                      const cls = data.timingData!.goodDays.includes(day)
                        ? 'g'
                        : data.timingData!.prepareDays.includes(day)
                          ? 'p'
                          : '';
                      return (
                        <button
                          key={day}
                          type="button"
                          className={cls}
                          aria-pressed={selectedDay === day}
                          onClick={() => setSelectedDay(day)}
                        >
                          {day}
                        </button>
                      );
                    }
                  )}
                </div>
                <p className="cs" style={{minHeight: '40px', color: 'var(--ink)'}}>
                  {getDayLine()}
                </p>
                <div className="legend">
                  <span>
                    <i style={{background: 'var(--p-swasthya-bg)', border: '1px solid var(--p-swasthya)'}} />
                    {copy.reportGoodDayLegend}
                  </span>
                  <span>
                    <i style={{background: 'var(--p-artha-bg)', border: '1px solid var(--p-artha)'}} />
                    {copy.reportPrepareFirstLegend}
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
};
