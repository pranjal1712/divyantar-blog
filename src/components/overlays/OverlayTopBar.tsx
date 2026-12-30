import React from 'react';
import {useAppStore} from '../../store/useAppStore';

interface OverlayTopBarProps {
  title: string;
  right?: React.ReactNode;
  onBack?: () => void;
}

export const OverlayTopBar: React.FC<OverlayTopBarProps> = ({title, right, onBack}) => {
  const {state, closeOverlay} = useAppStore();
  const backLabel = state.language === 'hi' ? 'वापस' : 'Back';

  return (
    <div className="ovtop">
      <button
        type="button"
        className="back dv-back-btn"
        data-testid="overlay-back-btn"
        aria-label={backLabel}
        onClick={onBack ?? closeOverlay}
      >
        <span aria-hidden="true" style={{fontSize: '16px', lineHeight: 1}}>
          ←
        </span>
        <span>{backLabel}</span>
      </button>
      <b
        style={{
          fontSize: '15px',
          fontWeight: 600,
          color: '#FBF5E6',
          textAlign: 'center',
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {title}
      </b>
      <span
        style={{
          minWidth: '44px',
          display: 'inline-flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
        }}
      >
        {right ?? null}
      </span>
    </div>
  );
};
