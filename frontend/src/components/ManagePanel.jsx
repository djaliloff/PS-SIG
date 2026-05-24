import React, { useState, useEffect } from 'react';
import { listLocals, deleteLocal } from '../api';
import EditModal from './EditModal';

export default function ManagePanel() {
  const [activeTab, setActiveTab] = useState('locals');
  const [locals, setLocals] = useState([]);
  const [loading, setLoading] = useState(true);

  // Edit/Add State
  const [modalType, setModalType] = useState(null); // 'local' | null
  const [editItem, setEditItem] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const l = await listLocals();
      setLocals(l);
    } catch (err) {
      console.error('ManagePanel load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openAddLocal = () => {
    setModalType('local');
    setEditItem(null);
  };
  const openEditLocal = (item) => {
    setModalType('local');
    setEditItem(item);
  };
  const handleDeleteLocal = async (id) => {
    if (!window.confirm('Voulez-vous vraiment supprimer ce local ?')) return;
    try {
      await deleteLocal(id);
      loadData();
    } catch (err) {
      alert("Erreur lors de la suppression du local.");
    }
  };

  
  const handleSaved = () => {
    loadData(); // reload list after add/edit
    // Also trigger global map refresh to see new points immediately
    window.dispatchEvent(new CustomEvent('djtsig-refresh-map'));
  };

  return (
    <div className="manage-panel">
      <div className="section-header">Gestion des données</div>

      {/* Tabs */}
      <div className="manage-tabs">
        <button
          className={`manage-tab ${activeTab === 'locals' ? 'active' : ''}`}
          onClick={() => setActiveTab('locals')}
        >
          🏢 Locaux
        </button>
        <button
          className={`manage-tab ${activeTab === 'pois' ? 'active' : ''}`}
          onClick={() => setActiveTab('pois')}
        >
          ⭐ POIs
        </button>
      </div>

      {/* Content */}
      <div className="manage-content">
        {loading ? (
          <div className="loading-spinner" style={{ margin: '30px auto' }} />
        ) : activeTab === 'locals' ? (
          <>
            <button className="manage-btn-add" onClick={openAddLocal}>
              + Ajouter un Local
            </button>
            <div className="manage-list">
              {locals.map(l => (
                <div key={l.id} className="manage-list-item">
                  <div className="manage-item-info">
                    <strong>{l.is_active ? '🔴 Concurrent' : '🟢 Disponible'} #{l.id}</strong>
                    <div className="manage-item-sub">
                      {l.surface_m2 ? `${l.surface_m2}m²` : '? m²'} • {l.address || 'Sans adresse'}
                    </div>
                  </div>
                  <div className="manage-item-actions">
                    <button className="btn-icon" onClick={() => openEditLocal(l)} title="Modifier">✏️</button>
                    <button className="btn-icon" onClick={() => handleDeleteLocal(l.id)} title="Supprimer">🗑️</button>
                  </div>
                </div>
              ))}
              {locals.length === 0 && <div className="manage-empty">Aucun local trouvé.</div>}
            </div>
          </>
        ) : (
          <>
            <button className="manage-btn-add" onClick={openAddPOI}>
              + Ajouter un POI
            </button>
            <div className="manage-list">
              {pois.map(p => (
                <div key={p.id} className="manage-list-item">
                  <div className="manage-item-info">
                    <strong>⭐ {p.name || `POI #${p.id}`}</strong>
                    <div className="manage-item-sub">Attractivité: {p.attractiveness}/10</div>
                  </div>
                  <div className="manage-item-actions">
                    <button className="btn-icon" onClick={() => openEditPOI(p)} title="Modifier">✏️</button>
                    <button className="btn-icon" onClick={() => handleDeletePOI(p.id)} title="Supprimer">🗑️</button>
                  </div>
                </div>
              ))}
              {pois.length === 0 && <div className="manage-empty">Aucun POI trouvé.</div>}
            </div>
          </>
        )}
      </div>

      {/* Modal */}
      {modalType && (
        <EditModal
          type={modalType}
          initialData={editItem}
          onClose={() => setModalType(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
