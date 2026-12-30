import React from 'react';
import {useAppStore} from '../store/useAppStore';
import {Icon} from './SvgSprites';

export const Toast: React.FC = () => {
  const {state} = useAppStore();
  const message = typeof state.toastMessage === 'string' ? state.toastMessage.trim() : '';
  const visible = Boolean(state.toastVisible && message);

  if (!visible) return null;

  return (
    <div className="toast show" role="status" aria-live="polite" data-testid="app-toast">
      <Icon name="check" />
      <span>{message}</span>
    </div>
  );
};
