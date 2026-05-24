const express = require('express');
const router = express.Router();
const db = require('../db');

/**
 * GET /api/search
 * Query params:
 *   q          - text search in school name
 *   zone       - filter by zone name (partial match)
 *   min_capacity - minimum capacity
 *   max_capacity - maximum capacity
 *   actif      - filter by actif status ('true', 'false', or 'all' for all)
 *   min_score  - minimum Location Score (0–100), triggers scoring sub-query
 *   limit      - max results (default 50)
 *   offset     - pagination offset (default 0)
 */
router.get('/', async (req, res) => {
  const {
    q = '',
    zone = '',
    min_capacity,
    max_capacity,
    actif = 'all',
    min_score,
    limit = 50,
    offset = 0,
  } = req.query;

  const filters = [];
  const params = [];

  // Filter by actif status if specified
  if (actif !== 'all') {
    filters.push(`s.actif = ${actif === 'true' ? 'TRUE' : 'FALSE'}`);
  }

  if (q.trim()) {
    // Ensure proper encoding for Unicode text
    const searchTerm = q.trim();
    console.log('Search term:', searchTerm, 'Length:', searchTerm.length);
    params.push(`%${searchTerm}%`);
    filters.push(`s.nom ILIKE $${params.length}`);
  }

  if (zone.trim()) {
    params.push(`%${zone.trim()}%`);
    filters.push(`EXISTS (
      SELECT 1 FROM app_data.zone z
      WHERE z.nom_uv ILIKE $${params.length}
        AND ST_Within(s.geom, z.geom)
    )`);
  }

  if (min_capacity !== undefined && !isNaN(min_capacity)) {
    params.push(parseFloat(min_capacity));
    filters.push(`s.capacite_max >= $${params.length}`);
  }

  if (max_capacity !== undefined && !isNaN(max_capacity)) {
    params.push(parseFloat(max_capacity));
    filters.push(`s.capacite_max <= $${params.length}`);
  }

  const whereClause = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';

  try {
    console.log('Executing search with filters:', filters.length, 'params:', params.length);
    
    // Simple query without complex scoring for now
    let result;
    try {
      result = await db.query(`
        SELECT
          s.school_id             AS id,
          s.nom                 AS name,
          s.capacite_max         AS capacite_max,
          s.eleves_inscrits     AS eleves_inscrits,
          s.classification        AS classification,
          s.actif               AS actif,
          ST_X(ST_Transform(s.geom, 4326)) AS lon,
          ST_Y(ST_Transform(s.geom, 4326)) AS lat,
          50.0                  AS location_score -- Default score for now
        FROM app_data.primary_school s
        ${whereClause}
        ORDER BY s.school_id
        LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}
      `, params);
    } catch (queryErr) {
      console.error('Database query error:', queryErr);
      throw queryErr;
    }

    // Count total matches (without pagination)
    const countSql = `
      SELECT COUNT(*) AS total
      FROM app_data.primary_school s
      ${whereClause}
    `;
    // Use same params for count (without limit/offset)
    const countParams = params.length > 2 ? params.slice(0, -2) : params.slice(0, filters.length);
    const countResult = await db.query(countSql, countParams);

    return res.json({
      total: parseInt(countResult.rows[0]?.total || 0),
      limit: parseInt(limit),
      offset: parseInt(offset),
      results: result.rows.map(r => ({
        id: r.id,
        name: r.name,
        capacite_max: r.capacite_max,
        eleves_inscrits: r.eleves_inscrits,
        classification: r.classification,
        actif: r.actif,
        lon: parseFloat(r.lon),
        lat: parseFloat(r.lat),
        location_score: parseFloat(r.location_score) || 0,
      })),
    });
  } catch (err) {
    console.error('Search error details:', {
      message: err.message,
      stack: err.stack,
      query: 'SELECT search query failed',
      params: params.length > 0 ? params.map((p, i) => `$${i+1}: ${typeof p === 'string' ? p.substring(0, 50) + '...' : p}`).join(', ') : 'none'
    });
    return res.status(500).json({ error: 'Internal server error during search.' });
  }
});

/**
 * GET /api/search/zones
 * Returns all zone names for filter dropdown
 */
router.get('/zones', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT zone_id, nom_uv FROM app_data.zone ORDER BY nom_uv`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Zones fetch error:', err);
    return res.status(500).json({ error: 'Could not fetch zones.' });
  }
});

/**
 * GET /api/search/schools/inactive
 * Returns all inactive schools as GeoJSON for map layer
 */
router.get('/schools/inactive', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        s.school_id AS id,
        s.nom AS name,
        s.capacite_max AS capacity,
        s.eleves_inscrits AS enrolled,
        s.classification,
        ST_AsGeoJSON(ST_Transform(s.geom, 4326))::json AS geometry
      FROM app_data.primary_school s
      WHERE s.actif = FALSE
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          name: r.name,
          capacity: r.capacity,
          enrolled: r.enrolled,
          classification: r.classification,
          is_active: false,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Inactive schools fetch error:', err);
    return res.status(500).json({ error: 'Could not fetch inactive schools.' });
  }
});

/**
 * GET /api/search/schools/active
 * Returns all active schools as GeoJSON for map layer
 */
router.get('/schools/active', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        s.school_id AS id,
        s.nom AS name,
        s.capacite_max AS capacity,
        s.eleves_inscrits AS enrolled,
        s.classification,
        ST_AsGeoJSON(ST_Transform(s.geom, 4326))::json AS geometry
      FROM app_data.primary_school s
      WHERE s.actif = TRUE
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          name: r.name,
          capacity: r.capacity,
          enrolled: r.enrolled,
          classification: r.classification,
          is_active: true,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Active schools error:', err);
    return res.status(500).json({ error: 'Could not fetch active schools.' });
  }
});

/**
 * GET /api/search/pois
 * Returns empty GeoJSON since POIs are not used in PS-SIG
 */
router.get('/pois', async (req, res) => {
  try {
    const geojson = {
      type: 'FeatureCollection',
      features: [],
    };

    return res.json(geojson);
  } catch (err) {
    console.error('POIs fetch error:', err);
    return res.status(500).json({ error: 'Could not fetch POIs.' });
  }
});

/**
 * GET /api/search/zones/geojson
 * Returns all zones as GeoJSON for map overlay
 */
router.get('/zones/geojson', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        zone_id AS code,
        nom_uv AS name,
        ST_AsGeoJSON(ST_Transform(geom, 4326))::json AS geometry
      FROM app_data.zone
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: { code: r.code, name: r.name },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Zones GeoJSON error:', err);
    return res.status(500).json({ error: 'Could not fetch zones GeoJSON.' });
  }
});

/**
 * GET /api/search/roads
 * Returns all roads as GeoJSON (MultiLineString → FeatureCollection)
 */
router.get('/roads', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        r.road_id AS id,
        r.type,
        r.vitesse_pieton_estimee,
        r.accessible_pieton,
        ST_AsGeoJSON(ST_Transform(r.geom, 4326))::json AS geometry
      FROM app_data.road_network r
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          type: r.type,
          vitesse_pieton_estimee: r.vitesse_pieton_estimee,
          accessible_pieton: r.accessible_pieton,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Roads GeoJSON error:', err);
    return res.status(500).json({ error: 'Could not fetch roads GeoJSON.' });
  }
});

/**
 * GET /api/search/population
 * Returns population data as GeoJSON points (zone centroids)
 */
router.get('/population', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        p.id AS id,
        z.zone_id,
        2024 AS annee_recensement,
        p.population AS population_totale,
        ROUND(COALESCE((p."Pop 06-11" / NULLIF(p.population::numeric, 0)) * 100, 0), 2) AS pourcentage_cible,
        p."Pop 06-11" AS population_scolaire_estimee,
        ST_AsGeoJSON(ST_Transform(ST_Centroid(z.geom), 4326))::json AS geometry
      FROM app_data.population p
      JOIN app_data.zone z ON p."UV" = z.nom_uv
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          zone_id: r.zone_id,
          annee_recensement: r.annee_recensement,
          population_totale: parseInt(r.population_totale) || 0,
          pourcentage_cible: parseFloat(r.pourcentage_cible) || 0,
          population_scolaire_estimee: parseInt(r.population_scolaire_estimee) || 0,
          nombre_habitants: parseInt(r.population_totale) || 0,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Population GeoJSON error:', err);
    return res.status(500).json({ error: 'Could not fetch population GeoJSON.' });
  }
});

/**
 * GET /api/search/buffer-zones
 * Returns all buffer zones as GeoJSON for map layer
 */
router.get('/buffer-zones', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        bz.buffer_id AS id,
        bz.school_id,
        bz.rayon_metres,
        ST_AsGeoJSON(ST_Transform(bz.geom, 4326))::json AS geometry
      FROM app_data.buffer_zone bz
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          school_id: r.school_id,
          rayon_metres: r.rayon_metres,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Buffer zones GeoJSON error:', err);
    return res.status(500).json({ error: 'Could not fetch buffer zones GeoJSON.' });
  }
});

/**
 * GET /api/search/accessibility-zones
 * Returns all accessibility zones as GeoJSON for map layer
 */
router.get('/accessibility-zones', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        az.access_id AS id,
        az.school_id,
        az.temps_marche_max,
        az.distance_reelle_max,
        ST_AsGeoJSON(ST_Transform(az.geom, 4326))::json AS geometry
      FROM app_data.accessibility_zone az
    `);

    const geojson = {
      type: 'FeatureCollection',
      features: result.rows.map(r => ({
        type: 'Feature',
        geometry: r.geometry,
        properties: {
          id: r.id,
          school_id: r.school_id,
          temps_marche_max: r.temps_marche_max,
          distance_reelle_max: r.distance_reelle_max,
        },
      })),
    };

    return res.json(geojson);
  } catch (err) {
    console.error('Accessibility zones GeoJSON error:', err);
    return res.status(500).json({ error: 'Could not fetch accessibility zones GeoJSON.' });
  }
});

module.exports = router;
