import React, { useState, useCallback } from 'react';
import MapView from './components/MapView';
import ScoreCard from './components/ScoreCard';
import SearchPanel from './components/SearchPanel';
import LayerPanel from './components/LayerPanel';
import ManagePanel from './components/ManagePanel';
import Gestion from './components/Gestion';
import { scoreLocal } from './api';

const MAP_THEMES = {
  dark:  'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/bright',
};

const DEFAULT_LAYERS = {
  zones: true,
  roads: true,
  locals: true,
  competitors: true,
  pois: true,
  population: true,
  'buffer-zones': true,
  'accessibility-zones': true,
};

export const DEFAULT_LAYER_COLORS = {
  zones:       '#3b82f6',
  roads:       '#f59e0b',
  locals:      '#10b981',
  competitors: '#ef4444',
  pois:        '#8b5cf6',
  population:  '#06b6d4',
  'buffer-zones': '#10b981',
  'accessibility-zones': '#06b6d4',
};

const SIDEBAR_TABS = [
  { id: 'score', label: '📊 Score' },
  { id: 'search', label: '🔍 Search' },
  { id: 'layers', label: '🗺️ Layers' },
  { id: 'gestion', label: '🏫 School Management' },
];

export default function App() {
  const [scoreData, setScoreData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sidebarTab, setSidebarTab] = useState('score');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [visibleLayers, setVisibleLayers] = useState(DEFAULT_LAYERS);
  const [layerColors, setLayerColors] = useState(DEFAULT_LAYER_COLORS);
  const [mapTheme, setMapTheme] = useState('dark');

  const toggleMapTheme = useCallback(() => {
    setMapTheme(t => t === 'dark' ? 'light' : 'dark');
  }, []);

  const handleScoreResult = useCallback((data) => {
    setScoreData(data);
    setSidebarTab('score');
    if (sidebarCollapsed) setSidebarCollapsed(false);
  }, [sidebarCollapsed]);

  const toggleLayer = useCallback((layerId) => {
    setVisibleLayers(prev => ({ ...prev, [layerId]: !prev[layerId] }));
  }, []);

  const changeLayerColor = useCallback((layerId, color) => {
    setLayerColors(prev => ({ ...prev, [layerId]: color }));
  }, []);

  const handleSelectSearchResult = useCallback(async (item) => {
    window.dispatchEvent(new CustomEvent('djtsig-flyto', {
      detail: { lon: item.coordinates.lon, lat: item.coordinates.lat }
    }));
    setLoading(true);
    setSidebarTab('score');
    try {
      const result = await scoreLocal(item.id);
      setScoreData(result);
    } catch (e) {
      setScoreData({
        local: item,
        score: { final_score: item.location_score, breakdown: {} },
      });
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div className="app-container">
      {/* ── Header ───────────────────────────────────────── */}
      <header className="app-header">
        <div className="header-logo">
          <div className="header-logo-icon">🎓</div>
          <div>
            <div className="header-logo-text">PS-SIG</div>
            <div className="header-subtitle">Primary School Placement Decision Support System</div>
          </div>
        </div>

        <div className="header-mode-tabs">
          <button
            className={`header-mode-tab ${!sidebarCollapsed && sidebarTab === 'score' ? 'active' : ''}`}
            onClick={() => { setSidebarTab('score'); setSidebarCollapsed(false); }}
          >
            📊 Évaluation
          </button>
          <button
            className={`header-mode-tab ${!sidebarCollapsed && sidebarTab === 'search' ? 'active' : ''}`}
            onClick={() => { setSidebarTab('search'); setSidebarCollapsed(false); }}
          >
            🔍 Recherche
          </button>
          <button
            className={`header-mode-tab ${!sidebarCollapsed && sidebarTab === 'layers' ? 'active' : ''}`}
            onClick={() => { setSidebarTab('layers'); setSidebarCollapsed(false); }}
          >
            🗺️ Couches
          </button>
          <button
            className={`header-mode-tab ${!sidebarCollapsed && sidebarTab === 'manage' ? 'active' : ''}`}
            onClick={() => { setSidebarTab('manage'); setSidebarCollapsed(false); }}
          >
            ⚙️ Gestion
          </button>
        </div>

        <div className="header-spacer" />

        <div className="header-status">
          <div className="status-dot" />
          Nouvelle Ville — Constantine, Algérie
        </div>
      </header>

      {/* ── Map ──────────────────────────────────────────── */}
      <MapView
        visibleLayers={visibleLayers}
        layerColors={layerColors}
        onScoreResult={handleScoreResult}
        onLoading={setLoading}
        mapStyle={MAP_THEMES[mapTheme]}
      />

      {/* ── Map Theme Toggle ──────────────────────────────── */}
      <button
        className="map-theme-toggle"
        onClick={toggleMapTheme}
        title={mapTheme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
      >
        <span className="theme-icon">{mapTheme === 'dark' ? '☀️' : '🌙'}</span>
        <span>{mapTheme === 'dark' ? 'Clair' : 'Sombre'}</span>
      </button>

      {/* ── Sidebar Open Button (when collapsed) ─────────── */}
      {sidebarCollapsed && (
        <button
          className="sidebar-open-btn"
          onClick={() => setSidebarCollapsed(false)}
          title="Ouvrir le panneau"
        >
          ◀ Panneau
        </button>
      )}

      {/* ── Map Hint ─────────────────────────────────────── */}
      {!scoreData && !loading && (
        <div className="map-hint">
          🖱️ Click on the map to analyze school placement potential — or select an available site 🟢
        </div>
      )}

      {/* ── Loading Pulse ─────────────────────────────────── */}
      {loading && (
        <div style={{
          position: 'absolute',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 50,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-bright)',
          borderRadius: 24,
          padding: '10px 22px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          backdropFilter: 'blur(10px)',
          boxShadow: 'var(--shadow-glow)',
        }}>
          <div className="spinner" style={{ width: 18, height: 18, borderWidth: 2 }} />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>AHP scoring analysis in progress…</span>
        </div>
      )}

      {/* ── Sidebar ───────────────────────────────────────── */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        {/* Collapse Toggle */}
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarCollapsed(true)}
          title="Fermer le panneau"
        >
          Fermer
        </button>

        {/* Tabs */}
        <div className="sidebar-tabs">
          {SIDEBAR_TABS.map(tab => (
            <button
              key={tab.id}
              className={`sidebar-tab ${sidebarTab === tab.id ? 'active' : ''}`}
              onClick={() => setSidebarTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="sidebar-content">
          {/* Score Tab */}
          {sidebarTab === 'score' && (
            <>
              {loading && (
                <div className="loading-overlay">
                  <div className="spinner" />
                  <span style={{ fontSize: 12 }}>Calcul du score en cours…</span>
                </div>
              )}
              {!loading && !scoreData && (
                <div className="empty-state">
                  <div className="empty-state-icon">🖱️</div>
                  <div className="empty-state-text">
                    Cliquez n'importe où sur la carte pour obtenir le score de l'emplacement,
                    ou sélectionnez un local disponible <strong style={{ color: 'var(--success)' }}>🟢</strong>.
                  </div>
                </div>
              )}
              {!loading && scoreData && (
                <ScoreCard
                  data={scoreData}
                  title={scoreData.local ? 'Local Disponible' : 'Emplacement Personnalisé'}
                />
              )}
            </>
          )}

          {/* Search Tab */}
          {sidebarTab === 'search' && (
            <SearchPanel onSelectLocal={handleSelectSearchResult} />
          )}

          {/* Layers Tab */}
          {sidebarTab === 'layers' && (
            <LayerPanel
              visibleLayers={visibleLayers}
              layerColors={layerColors}
              onToggleLayer={toggleLayer}
              onChangeColor={changeLayerColor}
            />
          )}

          {/* School Management Tab */}
          {sidebarTab === 'gestion' && (
            <Gestion />
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '12px 16px',
          borderTop: '1px solid var(--border)',
          fontSize: 10,
          color: 'var(--text-muted)',
          display: 'flex',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}>
          <span>PS-SIG © 2026</span>
          <span>AHP Weighted Overlay · SRID 32632</span>
        </div>
      </aside>
    </div>
  );
}
