import React, { useState, useCallback } from 'react';
import { listLocals, createLocal, updateLocal, deleteLocal } from '../api';

export default function Gestion() {
  const [locals, setLocals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingLocal, setEditingLocal] = useState(null);
  const [mapSelectionMode, setMapSelectionMode] = useState(false);
  const [actifFilter, setActifFilter] = useState('all'); // 'all', 'active', 'inactive'

  // Form state for adding/editing schools
  const [formData, setFormData] = useState({
    nom: '',
    capacite_max: '',
    eleves_inscrits: '',
    classification: 'non évalué',
    actif: false,
    longitude: '',
    latitude: ''
  });

  const loadLocals = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listLocals();
      setLocals(data);
    } catch (err) {
      setError('Failed to load schools: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Filter schools based on actif status
  const filteredLocals = locals.filter(local => {
    if (actifFilter === 'all') return true;
    if (actifFilter === 'active') return local.actif === true;
    if (actifFilter === 'inactive') return local.actif === false;
    return true;
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const schoolData = {
        nom: formData.nom,
        capacite_max: parseInt(formData.capacite_max) || 0,
        eleves_inscrits: parseInt(formData.eleves_inscrits) || 0,
        classification: formData.classification,
        actif: formData.actif,
        lon: parseFloat(formData.longitude),
        lat: parseFloat(formData.latitude)
      };

      if (editingLocal) {
        await updateLocal(editingLocal.id, schoolData);
        setEditingLocal(null);
      } else {
        await createLocal(schoolData);
      }

      setFormData({
        nom: '',
        capacite_max: '',
        eleves_inscrits: '',
        classification: 'non évalué',
        actif: false,
        longitude: '',
        latitude: ''
      });
      setShowForm(false);
      await loadLocals();
    } catch (err) {
      setError('Failed to save school: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (local) => {
    setEditingLocal(local);
    setFormData({
      nom: local.nom || '',
      capacite_max: local.capacite_max?.toString() || '',
      eleves_inscrits: local.eleves_inscrits?.toString() || '',
      classification: local.classification || 'non évalué',
      actif: local.actif || false,
      longitude: local.coordinates?.lon?.toString() || '',
      latitude: local.coordinates?.lat?.toString() || ''
    });
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this school?')) {
      try {
        await deleteLocal(id);
        await loadLocals();
      } catch (err) {
        setError('Failed to delete school: ' + err.message);
      }
    }
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingLocal(null);
    setMapSelectionMode(false);
    setFormData({
      nom: '',
      capacite_max: '',
      eleves_inscrits: '',
      classification: 'non évalué',
      actif: false,
      longitude: '',
      latitude: ''
    });
  };

  // Handle map coordinate selection
  const handleMapSelection = useCallback((lon, lat) => {
    if (mapSelectionMode) {
      setFormData(prev => ({
        ...prev,
        longitude: lon.toString(),
        latitude: lat.toString()
      }));
      setMapSelectionMode(false);
    }
  }, [mapSelectionMode]);

  // Set up event listener for map selection and coordinate selection mode
  React.useEffect(() => {
    const handler = (e) => {
      const { lon, lat } = e.detail;
      handleMapSelection(lon, lat);
    };
    
    if (mapSelectionMode) {
      window.djtsigCoordinateSelection = true;
      window.addEventListener('djtsig-coordinate-selected', handler);
      return () => {
        window.djtsigCoordinateSelection = false;
        window.removeEventListener('djtsig-coordinate-selected', handler);
      };
    } else {
      window.djtsigCoordinateSelection = false;
    }
  }, [mapSelectionMode, handleMapSelection]);

  React.useEffect(() => {
    loadLocals();
  }, []);

  return (
    <div style={{ 
      padding: '20px', 
      backgroundColor: 'var(--bg-surface)', 
      minHeight: '100vh',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      height: '100vh'
    }}>
      <div style={{ marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <div>
          <h2 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '24px', fontWeight: '600' }}>
            School Management
          </h2>
          <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>
            Manage primary schools and their locations
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          style={{
            padding: '10px 20px',
            backgroundColor: 'var(--primary)',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: '500',
            boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
            transition: 'all 0.2s ease'
          }}
          onMouseOver={(e) => e.target.style.backgroundColor = 'var(--primary-dark)'}
          onMouseOut={(e) => e.target.style.backgroundColor = 'var(--primary)'}
        >
          + Add School
        </button>
      </div>

      {error && (
        <div style={{
          padding: '16px',
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: '12px',
          color: 'var(--danger)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px'
        }}>
          <div style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: 'var(--danger)',
            color: 'white',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '14px',
            fontWeight: 'bold'
          }}>
            !
          </div>
          <div>
            <div style={{ fontWeight: '500', marginBottom: '2px' }}>Error</div>
            <div style={{ fontSize: '14px' }}>{error}</div>
          </div>
        </div>
      )}

      {showForm && (
        <div style={{
          padding: '24px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border)',
          borderRadius: '16px',
          marginBottom: '24px',
          boxShadow: '0 4px 6px rgba(0,0,0,0.05)',
          flexShrink: 0,
          overflow: 'auto',
          maxHeight: '70vh'
        }}>
          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ marginTop: 0, marginBottom: '8px', color: 'var(--text-primary)', fontSize: '20px', fontWeight: '600' }}>
              {editingLocal ? 'Edit School' : 'Add New School'}
            </h3>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '14px' }}>
              {editingLocal ? 'Update the school information below' : 'Fill in the details to add a new school'}
            </p>
          </div>
          
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '16px', marginBottom: '16px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  School Name
                </label>
                <input
                  type="text"
                  value={formData.nom}
                  onChange={(e) => setFormData({...formData, nom: e.target.value})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                  placeholder="Enter school name"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Maximum Capacity
                </label>
                <input
                  type="number"
                  value={formData.capacite_max}
                  onChange={(e) => setFormData({...formData, capacite_max: e.target.value})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                  placeholder="Number of students"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Current Enrollment
                </label>
                <input
                  type="number"
                  value={formData.eleves_inscrits}
                  onChange={(e) => setFormData({...formData, eleves_inscrits: e.target.value})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                  placeholder="Current number of students"
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Classification
                </label>
                <select
                  value={formData.classification}
                  onChange={(e) => setFormData({...formData, classification: e.target.value})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease',
                    cursor: 'pointer'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                >
                  <option value="non évalué">Not Evaluated</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Status
                </label>
                <select
                  value={formData.actif.toString()}
                  onChange={(e) => setFormData({...formData, actif: e.target.value === 'true'})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease',
                    cursor: 'pointer'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                >
                  <option value="false">Inactive</option>
                  <option value="true">Active</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Longitude
                </label>
                <div style={{ display: 'flex', gap: '12px' }}>
                  <input
                    type="number"
                    step="0.000001"
                    value={formData.longitude}
                    onChange={(e) => setFormData({...formData, longitude: e.target.value})}
                    style={{
                      flex: 1,
                      padding: '12px',
                      border: '2px solid var(--border)',
                      borderRadius: '8px',
                      fontSize: '14px',
                      backgroundColor: 'var(--bg-surface)',
                      transition: 'all 0.2s ease'
                    }}
                    onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                    onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                    placeholder="6.625000"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setMapSelectionMode(true)}
                    style={{
                      padding: '12px 16px',
                      border: '2px solid var(--primary)',
                      borderRadius: '8px',
                      backgroundColor: mapSelectionMode ? 'var(--primary)' : 'var(--bg-surface)',
                      color: mapSelectionMode ? 'white' : 'var(--primary)',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: '500',
                      whiteSpace: 'nowrap',
                      transition: 'all 0.2s ease',
                      boxShadow: mapSelectionMode ? '0 2px 8px rgba(59, 130, 246, 0.3)' : 'none'
                    }}
                  >
                    {mapSelectionMode ? 'Click on map...' : 'Select on map'}
                  </button>
                </div>
                {mapSelectionMode && (
                  <div style={{ 
                    marginTop: '8px', 
                    padding: '8px 12px',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    border: '1px solid rgba(59, 130, 246, 0.3)',
                    borderRadius: '6px',
                    fontSize: '12px', 
                    color: 'var(--primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}>
                    <div style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--primary)',
                      animation: 'pulse 2s infinite'
                    }}></div>
                    Click anywhere on the map to select coordinates
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-primary)', fontWeight: '500', fontSize: '14px' }}>
                  Latitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={formData.latitude}
                  onChange={(e) => setFormData({...formData, latitude: e.target.value})}
                  style={{
                    width: '100%',
                    padding: '12px',
                    border: '2px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    backgroundColor: 'var(--bg-surface)',
                    transition: 'all 0.2s ease'
                  }}
                  onFocus={(e) => e.target.style.borderColor = 'var(--primary)'}
                  onBlur={(e) => e.target.style.borderColor = 'var(--border)'}
                  placeholder="36.315000"
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '24px', paddingTop: '20px', borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                onClick={handleCancel}
                style={{
                  padding: '12px 24px',
                  border: '2px solid var(--border)',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: '500',
                  transition: 'all 0.2s ease'
                }}
                onMouseOver={(e) => e.target.style.backgroundColor = 'var(--bg-hover)'}
                onMouseOut={(e) => e.target.style.backgroundColor = 'var(--bg-surface)'}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: '12px 24px',
                  border: '2px solid var(--primary)',
                  borderRadius: '8px',
                  backgroundColor: loading ? 'var(--border)' : 'var(--primary)',
                  color: loading ? 'var(--text-muted)' : 'white',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: '500',
                  transition: 'all 0.2s ease',
                  boxShadow: loading ? 'none' : '0 2px 4px rgba(59, 130, 246, 0.2)'
                }}
              >
                {loading ? 'Saving...' : (editingLocal ? 'Update School' : 'Add School')}
              </button>
            </div>
          </form>
        </div>
      )}

      {!showForm && (
        <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
          <div style={{ marginBottom: '20px', flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '20px', fontWeight: '600' }}>
                  Schools ({locals.length})
                </h3>
                <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>
                  Manage all primary schools in the system
                </p>
              </div>
            </div>
            
            {/* Filter Controls */}
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '12px',
              padding: '12px 16px',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              marginBottom: '16px'
            }}>
              <div style={{ 
                fontSize: '14px', 
                fontWeight: '500', 
                color: 'var(--text-primary)',
                whiteSpace: 'nowrap'
              }}>
                Filter by status:
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => setActifFilter('all')}
                  style={{
                    padding: '6px 12px',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    backgroundColor: actifFilter === 'all' ? 'var(--primary)' : 'var(--bg-surface)',
                    color: actifFilter === 'all' ? 'white' : 'var(--text-primary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: '500',
                    transition: 'all 0.2s ease'
                  }}
                >
                  All ({locals.length})
                </button>
                <button
                  onClick={() => setActifFilter('active')}
                  style={{
                    padding: '6px 12px',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    backgroundColor: actifFilter === 'active' ? 'var(--success)' : 'var(--bg-surface)',
                    color: actifFilter === 'active' ? 'white' : 'var(--text-primary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: '500',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Active ({locals.filter(s => s.actif).length})
                </button>
                <button
                  onClick={() => setActifFilter('inactive')}
                  style={{
                    padding: '6px 12px',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    backgroundColor: actifFilter === 'inactive' ? 'var(--warning)' : 'var(--bg-surface)',
                    color: actifFilter === 'inactive' ? 'white' : 'var(--text-primary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: '500',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Inactive ({locals.filter(s => !s.actif).length})
                </button>
              </div>
            </div>
          </div>
          
          <div style={{ flex: 1, overflow: 'auto' }}>
            {loading && (
              <div style={{ textAlign: 'center', padding: '60px 20px' }}>
                <div style={{ 
                  display: 'inline-block', 
                  width: '32px', 
                  height: '32px', 
                  border: '3px solid var(--border)',
                  borderTop: '3px solid var(--primary)', 
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite',
                  marginBottom: '16px'
                }}></div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '16px' }}>Loading schools...</div>
              </div>
            )}

            {!loading && filteredLocals.length === 0 && (
              <div style={{ 
                textAlign: 'center', 
                padding: '80px 20px', 
                color: 'var(--text-muted)',
                backgroundColor: 'var(--bg-card)',
                border: '2px dashed var(--border)',
                borderRadius: '16px'
              }}>
                <div style={{ fontSize: '48px', marginBottom: '16px' }}>{'\ud83c\udfeb'}</div>
                <div style={{ fontSize: '18px', fontWeight: '500', marginBottom: '8px' }}>
                  {locals.length === 0 ? 'No schools found' : 'No schools match this filter'}
                </div>
                <div style={{ fontSize: '14px' }}>
                  {locals.length === 0 ? 'Add your first school to get started' : 'Try changing the filter criteria'}
                </div>
              </div>
            )}

            {!loading && filteredLocals.length > 0 && (
              <div style={{ 
                display: 'grid', 
                gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', 
                gap: '16px',
                paddingBottom: '20px'
              }}>
                {filteredLocals.map((local) => (
                  <div
                    key={local.id}
                    style={{
                      padding: '16px',
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border)',
                      borderRadius: '12px',
                      transition: 'all 0.2s ease',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
                      position: 'relative',
                      overflow: 'hidden',
                      minHeight: '200px'
                    }}
                    onMouseOver={(e) => e.target.style.transform = 'translateY(-2px)'}
                    onMouseOut={(e) => e.target.style.transform = 'translateY(0)'}
                  >
                    <div style={{
                      position: 'absolute',
                      top: '0',
                      left: '0',
                      right: '0',
                      height: '3px',
                      backgroundColor: local.actif ? 'var(--success)' : 'var(--warning)'
                    }}></div>
                    
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h3 style={{ 
                          margin: 0, 
                          color: 'var(--text-primary)', 
                          fontSize: '18px',
                          fontWeight: '700',
                          marginBottom: '8px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          lineHeight: '1.3'
                        }}>
                          {local.name || `School #${local.id}`}
                        </h3>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px', flexWrap: 'wrap' }}>
                          <div style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px 6px',
                            borderRadius: '8px',
                            fontSize: '10px',
                            fontWeight: '500',
                            backgroundColor: local.actif ? 'rgba(34, 197, 94, 0.1)' : 'rgba(251, 146, 60, 0.1)',
                            color: local.actif ? 'var(--success)' : 'var(--warning)'
                          }}>
                            {local.actif ? 'Active' : 'Inactive'}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {local.capacite_max || 0} capacity
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        <button
                          onClick={() => handleEdit(local)}
                          style={{
                            padding: '6px 10px',
                            border: '1px solid var(--primary)',
                            borderRadius: '4px',
                            backgroundColor: 'var(--primary)',
                            color: 'white',
                            cursor: 'pointer',
                            fontSize: '11px',
                            fontWeight: '500',
                            transition: 'all 0.2s ease'
                          }}
                          onMouseOver={(e) => e.target.style.backgroundColor = 'var(--primary-dark)'}
                          onMouseOut={(e) => e.target.style.backgroundColor = 'var(--primary)'}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDelete(local.id)}
                          style={{
                            padding: '6px 10px',
                            border: '1px solid var(--danger)',
                            borderRadius: '4px',
                            backgroundColor: 'var(--danger)',
                            color: 'white',
                            cursor: 'pointer',
                            fontSize: '11px',
                            fontWeight: '500',
                            transition: 'all 0.2s ease'
                          }}
                          onMouseOver={(e) => e.target.style.backgroundColor = '#dc2626'}
                          onMouseOut={(e) => e.target.style.backgroundColor = 'var(--danger)'}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    
                    <div style={{ 
                      display: 'grid', 
                      gridTemplateColumns: '1fr 1fr', 
                      gap: '8px', 
                      fontSize: '12px', 
                      color: 'var(--text-secondary)',
                      paddingTop: '8px',
                      borderTop: '1px solid var(--border)'
                    }}>
                      <div>
                        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '1px' }}>Enrollment</div>
                        <div style={{ fontWeight: '500', color: 'var(--text-primary)' }}>{local.eleves_inscrits || 0}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '1px' }}>Class</div>
                        <div style={{ fontWeight: '500', color: 'var(--text-primary)' }}>{local.classification || 'N/A'}</div>
                      </div>
                      {local.coordinates && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '1px' }}>Location</div>
                          <div style={{ fontWeight: '500', color: 'var(--text-primary)', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {local.coordinates.lat.toFixed(4)}, {local.coordinates.lon.toFixed(4)}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
