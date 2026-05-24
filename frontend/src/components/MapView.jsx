import React, { useEffect, useRef, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import {
  getInactiveLocalsGeoJSON,
  getActiveLocalsGeoJSON,
  getPOIsGeoJSON,
  getZonesGeoJSON,
  getRoadsGeoJSON,
  getPopulationGeoJSON,
  getBufferZonesGeoJSON,
  getAccessibilityZonesGeoJSON,
  scoreCoordinate,
  scoreLocal,
} from '../api';

// Ali Mendjeli / Nouvelle Ville de Constantine, Algeria
const CONSTANTINE_CENTER = [6.625, 36.315];
const CONSTANTINE_ZOOM = 13;

// ── Add all custom layers ──────────────────────────────────────────────────────
function addAllLayers(map, colors) {
  const c = colors;

  // 1. Zones fill + outline + labels
  map.addLayer({
    id: 'zones-fill',
    type: 'fill',
    source: 'zones-src',
    paint: { 'fill-color': c.zones, 'fill-opacity': 0.06 },
  });
  map.addLayer({
    id: 'zones-outline',
    type: 'line',
    source: 'zones-src',
    paint: {
      'line-color': c.zones,
      'line-width': 1.5,
      'line-opacity': 0.55,
      'line-dasharray': [4, 2],
    },
  });
  map.addLayer({
    id: 'zones-label',
    type: 'symbol',
    source: 'zones-src',
    layout: {
      'text-field': ['get', 'name'],
      'text-size': 11,
      'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
      'text-anchor': 'center',
    },
    paint: {
      'text-color': c.zones,
      'text-halo-color': 'rgba(5,10,26,0.85)',
      'text-halo-width': 2,
    },
  });

  // 2. Population bubbles with variable sizes
  map.addLayer({
    id: 'population-circles',
    type: 'circle',
    source: 'population-src',
    paint: {
      'circle-radius': [
        'interpolate', ['linear'], ['get', 'population_scolaire_estimee'],
        0, 4, 200, 8, 1000, 15, 3000, 25,
      ],
      'circle-color': c.population,
      'circle-opacity': 0.35,
      'circle-stroke-color': c.population,
      'circle-stroke-width': 1,
      'circle-stroke-opacity': 0.6,
    },
  });

  // 3. Roads
  map.addLayer({
    id: 'roads-lines',
    type: 'line',
    source: 'roads-src',
    paint: {
      'line-color': c.roads,
      'line-width': [
        'match', ['get', 'type_route'],
        'Principale', 2.5, 'Secondaire', 1.5, 'Type_T', 1.0, 1.2,
      ],
      'line-opacity': 0.75,
    },
  });

  // 4. Inactive schools (potential sites)
  map.addLayer({
    id: 'locals-circles',
    type: 'circle',
    source: 'locals-src',
    paint: {
      'circle-radius': 7,
      'circle-color': c.locals,
      'circle-stroke-color': '#ecfdf5',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  });

  // 5. Active competitors
  map.addLayer({
    id: 'competitors-circles',
    type: 'circle',
    source: 'competitors-src',
    paint: {
      'circle-radius': 7,
      'circle-color': c.competitors,
      'circle-stroke-color': '#fef2f2',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  });

  // 6. Buffer Zones
  map.addLayer({
    id: 'buffer-zones-fill',
    type: 'fill',
    source: 'buffer-zones-src',
    paint: { 'fill-color': c.locals, 'fill-opacity': 0.02 },
  });
  map.addLayer({
    id: 'buffer-zones-outline',
    type: 'line',
    source: 'buffer-zones-src',
    paint: {
      'line-color': c.locals,
      'line-width': 1.2,
      'line-opacity': 0.4,
      'line-dasharray': [4, 2],
    },
  });

  // 7. Accessibility Zones
  map.addLayer({
    id: 'accessibility-zones-fill',
    type: 'fill',
    source: 'accessibility-zones-src',
    paint: { 'fill-color': c.population, 'fill-opacity': 0.01 },
  });
  map.addLayer({
    id: 'accessibility-zones-outline',
    type: 'line',
    source: 'accessibility-zones-src',
    paint: {
      'line-color': c.population,
      'line-width': 0.8,
      'line-opacity': 0.3,
      'line-dasharray': [2, 1],
    },
  });

  // 8. School Facilities (not used in PS-SIG)
  map.addLayer({
    id: 'pois-circles',
    type: 'circle',
    source: 'pois-src',
    paint: {
      'circle-radius': 6,
      'circle-color': c.pois,
      'circle-stroke-color': '#f5f3ff',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.85,
    },
  });
}

// ── Add empty sources ─────────────────────────────────────────────────
function addAllSources(map) {
  map.addSource('zones-src',             { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('roads-src',             { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('locals-src',            { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('competitors-src',       { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('pois-src',              { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('population-src',       { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('buffer-zones-src',      { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('accessibility-zones-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
}

// ── Load all GeoJSON data into the map sources ────────────────────────────────
async function loadAllData(map) {
  const [inactiveLocals, activeLocals, pois, zones, roads, population, bufferZones, accessibilityZones] = await Promise.all([
    getInactiveLocalsGeoJSON(),
    getActiveLocalsGeoJSON(),
    getPOIsGeoJSON(),
    getZonesGeoJSON(),
    getRoadsGeoJSON(),
    getPopulationGeoJSON(),
    getBufferZonesGeoJSON(),
    getAccessibilityZonesGeoJSON(),
  ]);
  map.getSource('zones-src').setData(zones);
  map.getSource('roads-src').setData(roads);
  map.getSource('locals-src').setData(inactiveLocals);
  map.getSource('competitors-src').setData(activeLocals);
  map.getSource('pois-src').setData(pois);
  map.getSource('population-src').setData(population);
  map.getSource('buffer-zones-src').setData(bufferZones);
  map.getSource('accessibility-zones-src').setData(accessibilityZones);
}

// ── Apply colors to already-existing layers ───────────────────────────────────
function applyColors(map, colors) {
  const safe = (layerId) => map.getLayer(layerId);

  if (safe('zones-fill'))    map.setPaintProperty('zones-fill',    'fill-color',  colors.zones);
  if (safe('zones-outline')) map.setPaintProperty('zones-outline', 'line-color',  colors.zones);
  if (safe('zones-label'))   map.setPaintProperty('zones-label',   'text-color',  colors.zones);

  if (safe('roads-lines'))   map.setPaintProperty('roads-lines',   'line-color',  colors.roads);

  if (safe('locals-circles'))      map.setPaintProperty('locals-circles',      'circle-color', colors.locals);
  if (safe('competitors-circles')) map.setPaintProperty('competitors-circles', 'circle-color', colors.competitors);
  if (safe('pois-circles'))        map.setPaintProperty('pois-circles',        'circle-color', colors.pois);

  if (safe('population-circles')) {
    map.setPaintProperty('population-circles', 'circle-color',        colors.population);
    map.setPaintProperty('population-circles', 'circle-stroke-color', colors.population);
  }

  // New layers for PS-SIG
  if (safe('buffer-zones-fill'))         map.setPaintProperty('buffer-zones-fill',         'fill-color', colors.locals);
  if (safe('buffer-zones-outline'))       map.setPaintProperty('buffer-zones-outline',       'line-color', colors.locals);
  if (safe('accessibility-zones-fill'))     map.setPaintProperty('accessibility-zones-fill',     'fill-color', colors.population);
  if (safe('accessibility-zones-outline'))    map.setPaintProperty('accessibility-zones-outline',    'line-color', colors.population);
}

export default function MapView({ visibleLayers, layerColors, onScoreResult, onLoading, mapStyle }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const dataLoadedRef = useRef(false);
  const currentStyleRef = useRef(mapStyle);
  const layerColorsRef = useRef(layerColors);

  // Keep colors ref in sync for use inside async callbacks
  useEffect(() => { layerColorsRef.current = layerColors; }, [layerColors]);

  // ── Initialize Map ─────────────────────────────────────────
  useEffect(() => {
    if (mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: mapStyle || 'https://tiles.openfreemap.org/styles/dark',
      center: CONSTANTINE_CENTER,
      zoom: CONSTANTINE_ZOOM,
      antialias: true,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    map.on('load', async () => {
      if (dataLoadedRef.current) return;
      dataLoadedRef.current = true;

      addAllSources(map);
      addAllLayers(map, layerColorsRef.current);

      try {
        await loadAllData(map);
      } catch (err) {
        console.warn('Could not load one or more map layers:', err.message);
      }

      // ── Interactive popups ──────────────────────────────────
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: true, offset: 10 });

      let pickMode = false;
      window.addEventListener('djtsig-pickmode-start', () => { pickMode = true; map.getCanvas().style.cursor = 'crosshair'; });
      window.addEventListener('djtsig-pickmode-stop',  () => { pickMode = false; map.getCanvas().style.cursor = ''; });
      
      // Global map refresh (reloads GeoJSON data)
      window.addEventListener('djtsig-refresh-map', async () => {
        try { await loadAllData(map); } catch(e) {}
      });

      map.on('click', 'locals-circles', async (e) => {
        e.preventDefault();
        const feature = e.features[0];
        const props = feature.properties;
        const coords = feature.geometry.coordinates;

        if (pickMode) {
          window.dispatchEvent(new CustomEvent('djtsig-location-picked', { detail: { lon: coords[0], lat: coords[1] } }));
          placeClickMarker(map, coords, '#ffffff');
          return;
        }

        placeClickMarker(map, coords, layerColorsRef.current.locals);
        onLoading(true);
        try {
          const result = await scoreLocal(props.id);
          onScoreResult(result);
          map.flyTo({ center: coords, zoom: Math.max(map.getZoom(), 15), speed: 0.8 });
        } catch (err) {
          console.error('Local score error:', err);
        } finally {
          onLoading(false);
        }
      });

      map.on('click', async (e) => {
        const { lng, lat } = e.lngLat;

        if (pickMode) {
          window.dispatchEvent(new CustomEvent('djtsig-location-picked', { detail: { lon: lng, lat: lat } }));
          placeClickMarker(map, [lng, lat], '#ffffff');
          return;
        }

        // Check if coordinate selection mode is active
        if (window.djtsigCoordinateSelection) {
          window.dispatchEvent(new CustomEvent('djtsig-coordinate-selected', { detail: { lon: lng, lat: lat } }));
          placeClickMarker(map, [lng, lat], '#10b981');
          return;
        }

        const features = map.queryRenderedFeatures(e.point, {
          layers: ['locals-circles', 'competitors-circles'],
        });
        if (features.length > 0) return;

        placeClickMarker(map, [lng, lat], '#3b82f6');
        onLoading(true);
        try {
          const result = await scoreCoordinate(lng, lat);
          onScoreResult(result);
        } catch (err) {
          console.error('Coordinate score error:', err);
        } finally {
          onLoading(false);
        }
      });

      const hoverLayers = {
        'locals-circles': (props) =>
          `<strong>Potential School Site</strong><br/>Capacity : ${props.capacity || '?'} students<br/>Enrolled : ${props.enrolled || '0'} students<br/>Classification : ${props.classification || 'Not evaluated'}<br/><em style="color:#60a5fa;font-size:10px">Click to score location</em>`,
        'competitors-circles': (props) =>
          `<strong>Active School</strong><br/>Capacity : ${props.capacity || '?'} students<br/>Enrolled : ${props.enrolled || '0'} students<br/>Classification : ${props.classification || 'Not evaluated'}<br/>Status : ${props.is_active ? 'Active' : 'Inactive'}`,
        'pois-circles': (props) =>
          `<strong>School Facility</strong><br/>${props.name || 'Unknown'}<br/>Type : ${props.type || 'Not specified'}`,
        'population-circles': (props) =>
          `<strong>Population Zone</strong><br/>Pop 06-11 : ${Number(props.population_scolaire_estimee).toLocaleString('fr-DZ')}<br/>Target : ${props.pourcentage_cible}%`,
        'roads-lines': (props) =>
          `<strong>Road</strong><br/>${props.type_route || 'Unknown type'}<br/>Walking speed : ${props.vitesse_pieton_estimee || '?'} m/s`,
        'zones-fill': (props) =>
          `<strong>Zone</strong><br/>${props.name}<br/>Code : ${props.zone_id}`,
      };

      Object.entries(hoverLayers).forEach(([layerId, buildHTML]) => {
        map.on('mouseenter', layerId, (e) => {
          map.getCanvas().style.cursor = layerId === 'competitors-circles' ? 'not-allowed' : 'pointer';
          const props = e.features[0].properties;
          // Debug: Log the properties to verify data is available
          if (layerId === 'locals-circles' || layerId === 'competitors-circles') {
            console.log('Hover properties for', layerId, ':', props);
          }
          const coords = e.features[0].geometry.type === 'Point'
            ? e.features[0].geometry.coordinates
            : e.lngLat.toArray();
          popup.setLngLat(coords).setHTML(buildHTML(props)).addTo(map);
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = 'crosshair';
          popup.remove();
        });
      });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      dataLoadedRef.current = false;
    };
  }, []);

  // ── Map style (theme) hot-swap ──────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapStyle || currentStyleRef.current === mapStyle) return;
    currentStyleRef.current = mapStyle;
    dataLoadedRef.current = false;

    const center = map.getCenter();
    const zoom = map.getZoom();
    const bearing = map.getBearing();
    const pitch = map.getPitch();

    map.setStyle(mapStyle);

    map.once('style.load', async () => {
      if (dataLoadedRef.current) return;
      dataLoadedRef.current = true;

      addAllSources(map);
      addAllLayers(map, layerColorsRef.current);
      map.jumpTo({ center, zoom, bearing, pitch });

      try {
        await loadAllData(map);
      } catch (err) {
        console.warn('Could not reload layers after style change:', err.message);
      }
    });
  }, [mapStyle]);

  // ── Layer color sync ────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    applyColors(map, layerColors);
  }, [layerColors]);

  // ── Layer visibility sync ──────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const layerMap = {
      zones:             ['zones-fill', 'zones-outline', 'zones-label'],
      roads:             ['roads-lines'],
      locals:            ['locals-circles'],
      competitors:        ['competitors-circles'],
      pois:              ['pois-circles'],
      population:        ['population-circles'],
      'buffer-zones':     ['buffer-zones-fill', 'buffer-zones-outline'],
      'accessibility-zones': ['accessibility-zones-fill', 'accessibility-zones-outline'],
    };

    Object.entries(layerMap).forEach(([key, layerIds]) => {
      layerIds.forEach(layerId => {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, 'visibility', visibleLayers[key] ? 'visible' : 'none');
        }
      });
    });
  }, [visibleLayers]);

  // ── Fly-to event from Search panel ────────────────────────
  const flyToLocal = useCallback((lon, lat) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [lon, lat], zoom: 16, speed: 1.2 });
    placeClickMarker(map, [lon, lat], layerColorsRef.current.locals);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      const { lon, lat } = e.detail;
      flyToLocal(lon, lat);
    };
    window.addEventListener('djtsig-flyto', handler);
    return () => window.removeEventListener('djtsig-flyto', handler);
  }, [flyToLocal]);

  return (
    <div className="map-container" ref={mapContainerRef} />
  );
}

// ── Pulsing click marker ───────────────────────────────────
function placeClickMarker(map, lngLat, color) {
  if (window._clickMarker) window._clickMarker.remove();
  const el = document.createElement('div');
  el.style.cssText = `
    width: 14px; height: 14px;
    border-radius: 50%;
    background: ${color};
    border: 2px solid white;
    box-shadow: 0 0 0 4px ${color}55;
    animation: mapPulse 1.8s ease-out infinite;
  `;
  window._clickMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
    .setLngLat(lngLat)
    .addTo(map);
}
