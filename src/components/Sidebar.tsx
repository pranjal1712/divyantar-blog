import React from 'react';
import {BRAND_NAME} from '../../config/brand';
import {getUiStrings} from '../lib/i18n';
import {useThemeMode} from '../lib/theme';
import {getFirstName} from '../lib/homeProfileHelpers';
import {useAppStore} from '../store/useAppStore';
import type {TabId} from '../types/divtara';
import {PWAInstallButton} from './PWAInstallButton';
import {Icon, LogoSvg} from './SvgSprites';

export const Sidebar: React.FC = () => {
  const {state, initials, setTab, openOverlay} = useAppStore();
  const {mode, toggleMode} = useThemeMode();
  const ui = getUiStrings(state.language);

  if (state.screen !== 'app') {
    return <aside className="side" aria-label="Main" />;
  }

  const isHi = state.language === 'hi';
  const tabs: [TabId, string, string][] = [
    ['home', ui.tabHome, 'home'],
    ['plan', ui.tabPlan, 'plan'],
    ['ask', ui.tabAsk, 'ask'],
    ['reports', isHi ? 'रिपोर्ट' : 'Reports', 'doc'],
    ['more', ui.tabMore, 'more'],
  ];

  return (
    <aside className="side" aria-label="Main">
      <div className="brand">
        <LogoSvg />
        <div>
          <b>{BRAND_NAME}</b>
          <span>{ui.productLine}</span>
        </div>
      </div>

      {tabs.map(([id, label, icon]) => (
        <button
          key={id}
          type="button"
          className="nv"
          aria-current={state.tab === id ? 'true' : undefined}
          onClick={() => setTab(id)}
        >
          <Icon name={icon} />
          <span style={{flex: 1, textAlign: 'left'}}>{label}</span>
        </button>
      ))}

      <div className="sp" />

      <button
        type="button"
        className="theme-switch"
        onClick={toggleMode}
        aria-label={mode === 'dusk' ? 'Switch to Daylight mode' : 'Switch to Dusk mode'}
      >
        <span style={{display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
          <Icon name={mode === 'dusk' ? 'sun' : 'dusk'} />
          <span>{mode === 'dusk' ? 'Daylight mode' : 'Dusk mode'}</span>
        </span>
        <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
          {mode === 'dusk' ? 'Paper' : 'Charcoal'}
        </span>
      </button>

      <PWAInstallButton variant="sidebar" />

      <button type="button" className="me" onClick={() => openOverlay('profile')}>
        <span className="av">{initials}</span>
        <span>
          <b>{getFirstName(state.name, 'Friend')}</b>
          <span>My profile</span>
        </span>
      </button>
    </aside>
  );
};
