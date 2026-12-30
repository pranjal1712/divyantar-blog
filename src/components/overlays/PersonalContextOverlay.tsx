import React, {useEffect, useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import type {PersonalContextItemKey} from '../../types/compass';
import {OverlayTopBar} from './OverlayTopBar';

export const PersonalContextOverlay: React.FC = () => {
  const {
    state,
    loadPersonalContext,
    editPersonalContextItem,
    deletePersonalContextItem,
    exportMyDataJson,
    openOverlay,
  } = useAppStore();

  const [loading, setLoading] = useState(false);
  const [editingKey, setEditingKey] = useState<PersonalContextItemKey | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [busyKey, setBusyKey] = useState<PersonalContextItemKey | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadPersonalContext().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadPersonalContext]);

  const ctx = state.personalContext;
  const visibleItems = (ctx?.items ?? []).filter((item) => !item.deleted);

  const handleSaveEdit = async (key: PersonalContextItemKey) => {
    if (busyKey) return;
    setBusyKey(key);
    const res = await editPersonalContextItem(key, draftValue.trim());
    setBusyKey(null);
    if (res.ok) {
      setEditingKey(null);
      setDraftValue('');
    }
  };

  const handleDelete = async (key: PersonalContextItemKey) => {
    if (busyKey) return;
    setBusyKey(key);
    await deletePersonalContextItem(key);
    setBusyKey(null);
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportMyDataJson();
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <OverlayTopBar title="What Divyantar knows about you" />
      <div className="sec" style={{paddingBottom: '32px'}}>
        <div className="card">
          <div className="ct">Transparent personal memory</div>
          <p className="cs" style={{marginTop: '6px', lineHeight: 1.55}}>
            Divyantar uses these plain-word notes (with your phone number and identifiers removed)
            so your plans, daily notes, and answers fit your real life. Edit or remove any item
            below at any time.
          </p>
        </div>

        {loading && !ctx && (
          <div className="card" style={{textAlign: 'center', padding: '24px'}}>
            <div className="spin" style={{margin: '0 auto 10px'}} />
            <p className="cs">Loading your personal context…</p>
          </div>
        )}

        {visibleItems.length > 0 ? (
          <div style={{display: 'grid', gap: '10px'}}>
            {visibleItems.map((item) => {
              const isEditing = editingKey === item.key;
              const isBusy = busyKey === item.key;
              return (
                <div className="card" key={item.key} style={{display: 'grid', gap: '8px'}}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: '8px',
                    }}
                  >
                    <b style={{fontSize: '14px', color: 'var(--ink)'}}>{item.label}</b>
                    <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
                      {item.userEdited ? 'Edited by you' : item.source}
                    </span>
                  </div>

                  {isEditing ? (
                    <div style={{display: 'grid', gap: '8px'}}>
                      <textarea
                        className="inp"
                        rows={2}
                        maxLength={240}
                        value={draftValue}
                        onChange={(e) => setDraftValue(e.target.value)}
                        style={{height: 'auto', padding: '10px 12px'}}
                      />
                      <div style={{display: 'flex', gap: '8px'}}>
                        <button
                          type="button"
                          className="btn gold"
                          style={{minHeight: '44px', flex: 1}}
                          disabled={isBusy}
                          onClick={() => void handleSaveEdit(item.key)}
                        >
                          {isBusy ? 'Saving…' : 'Save'}
                        </button>
                        <button
                          type="button"
                          className="btn soft"
                          style={{minHeight: '44px', flex: 1}}
                          disabled={isBusy}
                          onClick={() => setEditingKey(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p
                        style={{
                          margin: 0,
                          fontSize: '13.5px',
                          color: 'var(--ink)',
                          lineHeight: 1.5,
                        }}
                      >
                        {item.value || 'Not set'}
                      </p>
                      <div style={{display: 'flex', gap: '14px', marginTop: '2px'}}>
                        {item.editable && (
                          <button
                            type="button"
                            className="lnk"
                            style={{minHeight: '36px', fontSize: '12.5px'}}
                            disabled={isBusy}
                            onClick={() => {
                              setEditingKey(item.key);
                              setDraftValue(item.value);
                            }}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          className="lnk"
                          style={{minHeight: '36px', fontSize: '12.5px', color: 'var(--red)'}}
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.key)}
                        >
                          {isBusy ? 'Removing…' : 'Remove'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ) : !loading ? (
          <div className="card">
            <p className="cs" style={{margin: 0}}>
              No personal context items stored yet. Complete a check-in or rate your life areas to
              personalise your Disha.
            </p>
          </div>
        ) : null}

        <div className="card" style={{display: 'grid', gap: '10px'}}>
          <div className="ct">Your DPDP data controls</div>
          <p className="cs" style={{margin: 0, fontSize: '12.5px'}}>
            Download a complete copy of your Divyantar records as JSON, or permanently delete your
            account and every stored record.
          </p>
          <button
            type="button"
            className="btn soft"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            {exporting ? 'Preparing JSON export…' : 'Export all my data (JSON)'}
          </button>
          <button
            type="button"
            className="btn danger-line"
            onClick={() => openOverlay('profile')}
          >
            Go to Delete my account &amp; data
          </button>
        </div>
      </div>
    </>
  );
};
