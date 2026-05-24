import React, { useState, useEffect, useCallback } from 'react';
import { createLocal, updateLocal } from '../api';

/**
 * EditModal - Add/Edit a School.
 * Props:
 *   initialData : existing record (for edit) or null (for create)
 *   onClose()
 *   onSaved(updatedGeoJSON) : called after successful save
 */
export default function EditModal({ initialData, onClose, onSaved }) {
  const isEdit = !!initialData;

  //  Form state 
  const [name,          setName]          = useState(initialData?.name ?? '');
  const [capaciteMax,   setCapaciteMax]   = useState(initialData?.capacite_max?.toString() ?? '');
  const [elevesInscrits, setElevesInscrits] = useState(initialData?.eleves_inscrits?.toString() ?? '');
  const [classification, setClassification] = useState(initialData?.classification ?? 'non évalué');
  const [isActive,      setIsActive]      = useState(initialData?.is_active ?? false);
  const [lon,           setLon]           = useState(initialData?.lon ?? initialData?.coordinates?.lon ?? '');
  const [lat,           setLat]           = useState(initialData?.lat ?? initialData?.coordinates?.lat ?? '');

  const [picking,  setPicking]  = useState(false);  // map-pick mode active
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState(null);
  const [success,  setSuccess]  = useState(false);

  // ── Listen for map-picked coordinate ────────────────────────
  useEffect(() => {
    const handler = (e) => {
      const { lon: pickedLon, lat: pickedLat } = e.detail;
      setLon(pickedLon.toFixed(6));
      setLat(pickedLat.toFixed(6));
      setPicking(false);
      window.dispatchEvent(new CustomEvent('djtsig-pickmode-stop'));
    };
    window.addEventListener('djtsig-location-picked', handler);
    return () => window.removeEventListener('djtsig-location-picked', handler);
  }, []);

  // Cleanup: exit pick mode if modal closes
  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('djtsig-pickmode-stop'));
    };
  }, []);

  const startPicking = useCallback(() => {
    setPicking(true);
    window.dispatchEvent(new CustomEvent('djtsig-pickmode-start'));
  }, []);

  const stopPicking = useCallback(() => {
    setPicking(false);
    window.dispatchEvent(new CustomEvent('djtsig-pickmode-stop'));
  }, []);

  // ── Submit ───────────────────────────────────────────────────
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!lon || !lat) {
      setError('Veuillez sélectionner une position sur la carte.');
      return;
    }

    if (!name || name.trim() === '') {
      setError('Le nom de l\'école est obligatoire.');
      return;
    }

    if (capaciteMax && parseFloat(capaciteMax) <= 0) {
      setError('La capacité doit être supérieure à 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nom: name,
        capacite_max: capaciteMax ? parseInt(capaciteMax) : 0,
        eleves_inscrits: elevesInscrits ? parseInt(elevesInscrits) : 0,
        classification: classification,
        actif: isActive,
        lon: parseFloat(lon),
        lat: parseFloat(lat),
      };
      
      const result = isEdit
        ? await updateLocal(initialData.id, payload)
        : await createLocal(payload);

      setSuccess(true);
      setTimeout(() => {
        onSaved(result);
        onClose();
      }, 900);
    } catch (err) {
      setError(err.response?.data?.error || 'Erreur serveur. Réessayez.');
    } finally {
      setSaving(false);
    }
  };

  const verb = isEdit ? 'Modifier' : 'Ajouter';

  return (
    <>
      {/* Backdrop */}
      <div
        className="modal-backdrop"
        onClick={picking ? undefined : onClose}
        style={{ cursor: picking ? 'crosshair' : 'default' }}
      />

      {/* Modal Box */}
      <div className="modal-box" role="dialog" aria-modal="true">
        {/* Header */}
        <div className="modal-header">
          <div className="modal-title">
            <span className="modal-title-icon">🏢</span>
            {verb} École
          </div>
          {!picking && (
            <button className="modal-close-btn" onClick={onClose} aria-label="Fermer">✕</button>
          )}
        </div>

        {/* Pick-mode banner */}
        {picking && (
          <div className="pick-banner">
            <span className="pick-banner-dot" />
            <span>Cliquez sur la carte pour choisir l'emplacement…</span>
            <button className="pick-cancel-btn" onClick={stopPicking}>Annuler</button>
          </div>
        )}

        {/* Form */}
        {!picking && (
          <form className="modal-form" onSubmit={handleSubmit}>
            {/* Location picker */}
            <div className="modal-field">
              <label className="modal-label">📍 Position (WGS84)</label>
              <div className="modal-location-row">
                <input
                  className="modal-input modal-input-coord"
                  type="number"
                  step="0.000001"
                  placeholder="Longitude"
                  value={lon}
                  onChange={e => setLon(e.target.value)}
                />
                <input
                  className="modal-input modal-input-coord"
                  type="number"
                  step="0.000001"
                  placeholder="Latitude"
                  value={lat}
                  onChange={e => setLat(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-pick-map"
                  onClick={startPicking}
                  title="Choisir sur la carte"
                >
                  🗺️ Carte
                </button>
              </div>
              {lon && lat && (
                <div className="modal-coord-preview">
                  ✅ {parseFloat(lat).toFixed(5)}°N, {parseFloat(lon).toFixed(5)}°E
                </div>
              )}
            </div>

            {/* School fields */}
            <div className="modal-field">
              <label className="modal-label">🏫 Nom de l'école</label>
              <input
                className="modal-input"
                type="text"
                placeholder="Ex: École primaire Ibn Sina"
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="modal-field">
              <label className="modal-label">� Capacité maximale</label>
              <input
                className="modal-input"
                type="number"
                min="1"
                placeholder="Nombre d'élèves maximum"
                value={capaciteMax}
                onChange={e => setCapaciteMax(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label className="modal-label">📊 Élèves inscrits</label>
              <input
                className="modal-input"
                type="number"
                min="0"
                placeholder="Nombre d'élèves actuels"
                value={elevesInscrits}
                onChange={e => setElevesInscrits(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label className="modal-label">📝 Classification</label>
              <select
                className="modal-input"
                value={classification}
                onChange={e => setClassification(e.target.value)}
              >
                <option value="non évalué">Non évalué</option>
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
            </div>
            <div className="modal-field">
              <label className="modal-label">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={e => setIsActive(e.target.checked)}
                />
                {' '}École active
              </label>
            </div>

            {/* Error / Success */}
            {error && (
              <div className="modal-alert modal-alert-error">⚠️ {error}</div>
            )}
            {success && (
              <div className="modal-alert modal-alert-success">
                ✅ École {isEdit ? 'mise à jour' : 'créée'} avec succès !
              </div>
            )}

            {/* Actions */}
            <div className="modal-actions">
              <button type="button" className="btn-modal-cancel" onClick={onClose}>
                Annuler
              </button>
              <button type="submit" className="btn-modal-save" disabled={saving || success}>
                {saving ? '⏳ Enregistrement…' : `💾 ${verb}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
