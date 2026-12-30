import React from 'react';
import {getUiStrings} from '../lib/i18n';
import {useAppStore} from '../store/useAppStore';
import type {TabId} from '../types/divtara';
import {Icon} from './SvgSprites';

export const BottomTabs: React.FC = () => {
  const {state, setTab} = useAppStore();
  const ui = getUiStrings(state.language);
  const isHi = state.language === 'hi';

  if (state.screen !== 'app' || state.overlay !== null) {
    return null;
  }

  // Part C approved 5-tab floating navy pill: Home · Disha · Ask (gold round centre) · Reports · You
  const tabs: Array<{id: TabId; label: string; icon: string}> = [
    {id: 'home', label: ui.tabHome || 'Home', icon: 'home'},
    {id: 'plan', label: ui.tabPlan || 'Disha', icon: 'plan'},
    {id: 'ask', label: ui.tabAsk || 'Ask', icon: 'ask'},
    {id: 'reports', label: isHi ? 'रिपोर्ट' : 'Reports', icon: 'doc'},
    {id: 'more', label: ui.tabMore || 'You', icon: 'more'},
  ];

  return (
    <div className="bnav-pill-wrap">
      <nav className="tabs bnav bnav-pill" aria-label="Main" data-testid="v2-bottom-nav">
        {tabs.map(({id, label, icon}) => {
          const active =
            state.tab === id ||
            (id === 'more' && state.tab === 'guide');
          if (id === 'ask') {
            return (
              <button
                key={id}
                type="button"
                className={`bnav-pill-ask${active ? ' on' : ''}`}
                aria-current={active ? 'true' : undefined}
                aria-label={label}
                data-testid="v2-nav-ask"
                onClick={() => setTab('ask')}
              >
                <span className="bnav-pill-ask-orb">
                  <Icon name="ask" />
                </span>
                <span className="bnav-pill-label">{label}</span>
              </button>
            );
          }
          return (
            <button
              key={id}
              type="button"
              className={`bnav-pill-item${active ? ' on' : ''}`}
              aria-current={active ? 'true' : undefined}
              data-testid={`v2-nav-${id}`}
              onClick={() => setTab(id)}
            >
              <span className="bnav-pill-ic">
                <Icon name={icon} />
              </span>
              <span className="bnav-pill-label">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
