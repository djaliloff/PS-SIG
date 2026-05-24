import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

/**
 * Score a WGS84 coordinate pair
 * @param {number} lon
 * @param {number} lat
 */
export const scoreCoordinate = (lon, lat) =>
  api.post('/score/coordinate', { lon, lat }).then(r => r.data);

/**
 * Score an existing inactive school by ID
 * @param {number} id
 */
export const scoreLocal = (id) =>
  api.get(`/score/school/${id}`).then(r => r.data);

/**
 * Search and filter available locals
 * @param {object} params
 */
export const searchLocals = (params = {}) =>
  api.get('/search', { params }).then(r => r.data);

/**
 * Get all zone names
 */
export const getZones = () =>
  api.get('/search/zones').then(r => r.data);

/**
 * Get inactive schools as GeoJSON
 */
export const getInactiveLocalsGeoJSON = () =>
  api.get('/search/schools/inactive').then(r => r.data);

/**
 * Get active schools as GeoJSON
 */
export const getActiveLocalsGeoJSON = () =>
  api.get('/search/schools/active').then(r => r.data);

/**
 * Get POIs as GeoJSON
 */
export const getPOIsGeoJSON = () =>
  api.get('/search/pois').then(r => r.data);

/**
 * Get zones as GeoJSON
 */
export const getZonesGeoJSON = () =>
  api.get('/search/zones/geojson').then(r => r.data);

/**
 * Get road network (RX_ROUTIER) as GeoJSON lines
 */
export const getRoadsGeoJSON = () =>
  api.get('/search/roads').then(r => r.data);

/**
 * Get population clusters as GeoJSON points
 */
export const getPopulationGeoJSON = () =>
  api.get('/search/population').then(r => r.data);

// ── Manage: Schools ──────────────────────────────────────────
export const listLocals      = ()         => api.get('/manage/schools').then(r => r.data);
export const createLocal     = (body)     => api.post('/manage/schools', body).then(r => r.data);
export const updateLocal     = (id, body) => api.put(`/manage/schools/${id}`, body).then(r => r.data);
export const deleteLocal     = (id)       => api.delete(`/manage/schools/${id}`).then(r => r.data);

// ── Additional GeoJSON endpoints ─────────────────────────────
export const getBufferZonesGeoJSON = () =>
  api.get('/search/buffer-zones').then(r => r.data);

export const getAccessibilityZonesGeoJSON = () =>
  api.get('/search/accessibility-zones').then(r => r.data);

export default api;
