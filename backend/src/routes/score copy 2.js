const express = require('express');
const router = express.Router();
const db = require('../db');

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
  SRID_WGS84: 4326,
  SRID_UTM: 32632,
  
  BUFFER_POPULATION: 500,
  BUFFER_SCHOOL_SEARCH: 2000,
  BUFFER_EUCLIDEAN: 500,
  ISOCHRONE_WALK_DISTANCE: 600,
  
  POPULATION_DENSITY_CAP: 10000,
  SCHOOL_AGE_BASELINE: 500,
  MAX_SCORE: 100,
  
  WEIGHTS: {
    POPULATION_DENSITY: 0.30,
    TARGET_DEMOGRAPHICS: 0.25,
    INFRASTRUCTURE_SATURATION: 0.20,
    ISOCHRONE_ACCESS: 0.15,
    EUCLIDEAN_BUFFER: 0.05,
    ROAD_CONNECTIVITY: 0.05,
  },
  
  // Pre-computed road scoring constants for SQL injection safety
  ROAD: {
    VOISINAGE_MAX_DIST: 200,
    VOISINAGE_SCORE: 100,
    SECONDAIRE_MAX_DIST: 300,
    SECONDAIRE_WEIGHT_PCT: 70,
    PRINCIPALE_MAX_DIST: 400,
    PRINCIPALE_WEIGHT_PCT: 40,
  },
  
  BOUNDS: { latMin: 18, latMax: 38, lonMin: -9, lonMax: 12 }
};

// Validate weights
const weightSum = Object.values(CONFIG.WEIGHTS).reduce((a, b) => a + b, 0);
if (Math.abs(weightSum - 1.0) > 0.001) {
  throw new Error(`AHP weights must sum to 1.0, got ${weightSum}`);
}

// ============================================================================
// SQL BUILDER — Pure SQL, no JS function calls inside strings
// ============================================================================

/**
 * Build the complete scoring query.
 * All dynamic values are passed as parameters ($1, $2, etc.).
 */
function buildScoreQuery() {
  return `
    WITH target AS (
      SELECT $4::geometry AS geom
    ),
    
    -- Population stats within 500m buffer
    population_stats AS (
      SELECT 
        COALESCE(SUM(p.population_totale), 0) AS total_pop,
        COALESCE(SUM(p.population_scolaire_estimee), 0) AS school_age_pop,
        GREATEST(0.0001, COALESCE(
          SUM(ST_Area(ST_Intersection(ST_Buffer(t.geom, $1), z.geom)::geography)) / 1000000.0,
          ST_Area(ST_Buffer(t.geom, $1)::geography) / 1000000.0
        )) AS buffer_area_km2
      FROM target t
      LEFT JOIN app_data.zone z ON ST_Intersects(ST_Buffer(t.geom, $1), z.geom)
      LEFT JOIN app_data.population p ON z.zone_id = p.zone_id
    ),
    
    -- Top 3 nearest active schools and their saturation
    school_saturation AS (
      SELECT 
        s.school_id,
        s.eleves_inscrits,
        s.capacite_max,
        CASE WHEN s.capacite_max > 0 
          THEN (s.eleves_inscrits::NUMERIC / s.capacite_max) 
          ELSE 0 
        END AS saturation_ratio
      FROM target t
      JOIN app_data.primary_school s ON s.actif = TRUE 
        AND ST_DWithin(s.geom, t.geom, $2)
      ORDER BY ST_Distance(s.geom, t.geom)
      LIMIT 3
    ),
    
    -- Best road by hierarchy and distance
    road_analysis AS (
      SELECT 
        r.road_type,
        ST_Distance(r.geom, t.geom) AS distance_m
      FROM target t
      JOIN app_data.road_network r 
        ON ST_DWithin(r.geom, t.geom, 500)
        AND r.road_type IN ('voisinage', 'secondaire', 'principale')
      ORDER BY 
        CASE r.road_type
          WHEN 'voisinage' THEN 1
          WHEN 'secondaire' THEN 2
          WHEN 'principale' THEN 3
          ELSE 4
        END,
        ST_Distance(r.geom, t.geom)
      LIMIT 1
    ),
    
    -- Walkable area along main roads
    isochrone_calc AS (
      SELECT 
        COALESCE(
          SUM(ST_Area(ST_Intersection(ST_Buffer(t.geom, $3), z.geom)::geography)) / 1000000.0,
          ST_Area(ST_Buffer(t.geom, $3)::geography) / 1000000.0
        ) AS reachable_area_km2
      FROM target t
      LEFT JOIN app_data.zone z ON ST_Intersects(ST_Buffer(t.geom, $3), z.geom)
      WHERE EXISTS (
        SELECT 1 FROM app_data.road_network r 
        WHERE ST_DWithin(r.geom, t.geom, $3)
          AND r.road_type IN ('principale', 'secondaire')
      )
    ),
    
    -- Raw score calculations
    raw_scores AS (
      SELECT 
        LEAST(100, (ps.total_pop / ps.buffer_area_km2 / $5) * 100) AS population_density_raw,
        LEAST(100, (ps.school_age_pop / $6) * 100) AS target_demographics_raw,
        COALESCE((SELECT AVG(saturation_ratio) * 100 FROM school_saturation), 0) AS infrastructure_raw,
        COALESCE((ic.reachable_area_km2 / 2.0) * 100, 0) AS isochrone_raw,
        100 AS euclidean_raw,
        COALESCE(
          CASE 
            WHEN ra.road_type = 'voisinage' THEN $7
            WHEN ra.road_type = 'secondaire' THEN GREATEST(0, $8 - (ra.distance_m / $9) * 100)
            WHEN ra.road_type = 'principale' THEN GREATEST(0, $10 - (ra.distance_m / $11) * 100)
            ELSE 0
          END,
          0
        ) AS road_connectivity_raw
      FROM population_stats ps
      CROSS JOIN isochrone_calc ic
      LEFT JOIN road_analysis ra ON true
    )
    
    SELECT 
      ROUND(rs.population_density_raw::NUMERIC, 2) AS population_density_score,
      ROUND(rs.target_demographics_raw::NUMERIC, 2) AS target_demographics_score,
      ROUND(LEAST(100, rs.infrastructure_raw)::NUMERIC, 2) AS infrastructure_score,
      ROUND(LEAST(100, rs.isochrone_raw)::NUMERIC, 2) AS isochrone_access_score,
      ROUND(rs.euclidean_raw::NUMERIC, 2) AS euclidean_buffer_score,
      ROUND(LEAST(100, rs.road_connectivity_raw)::NUMERIC, 2) AS road_connectivity_score,
      
      ROUND(ps.total_pop::NUMERIC, 0) AS total_population,
      ROUND(ps.school_age_pop::NUMERIC, 0) AS school_age_population,
      ROUND(ps.buffer_area_km2::NUMERIC, 4) AS analysis_area_km2,
      (SELECT COUNT(*) FROM school_saturation) AS nearby_schools_count,
      ROUND(COALESCE((SELECT AVG(saturation_ratio)::NUMERIC FROM school_saturation), 0), 2) AS avg_saturation_ratio,
      ra.road_type AS nearest_road_type,
      ROUND(COALESCE(ra.distance_m, -1)::NUMERIC, 1) AS nearest_road_distance_m,
      ROUND(COALESCE(ic.reachable_area_km2, 0)::NUMERIC, 4) AS isochrone_area_km2,
      
      ROUND(LEAST(100, GREATEST(0,
        (rs.population_density_raw * $12) +
        (rs.target_demographics_raw * $13) +
        (LEAST(100, rs.infrastructure_raw) * $14) +
        (LEAST(100, rs.isochrone_raw) * $15) +
        (rs.euclidean_raw * $16) +
        (LEAST(100, rs.road_connectivity_raw) * $17)
      ))::NUMERIC, 2) AS final_score
      
    FROM raw_scores rs
    CROSS JOIN population_stats ps
    LEFT JOIN road_analysis ra ON true
    CROSS JOIN isochrone_calc ic
  `;
}

// Parameter mapping for the query
function getQueryParams(geomWKT) {
  return [
    CONFIG.BUFFER_POPULATION,           // $1
    CONFIG.BUFFER_SCHOOL_SEARCH,        // $2
    CONFIG.ISOCHRONE_WALK_DISTANCE,     // $3
    geomWKT,                            // $4: the geometry
    CONFIG.POPULATION_DENSITY_CAP,      // $5
    CONFIG.SCHOOL_AGE_BASELINE,         // $6
    CONFIG.ROAD.VOISINAGE_SCORE,        // $7
    CONFIG.ROAD.SECONDAIRE_WEIGHT_PCT,  // $8
    CONFIG.ROAD.SECONDAIRE_MAX_DIST,    // $9
    CONFIG.ROAD.PRINCIPALE_WEIGHT_PCT,  // $10
    CONFIG.ROAD.PRINCIPALE_MAX_DIST,    // $11
    CONFIG.WEIGHTS.POPULATION_DENSITY,  // $12
    CONFIG.WEIGHTS.TARGET_DEMOGRAPHICS, // $13
    CONFIG.WEIGHTS.INFRASTRUCTURE_SATURATION, // $14
    CONFIG.WEIGHTS.ISOCHRONE_ACCESS,    // $15
    CONFIG.WEIGHTS.EUCLIDEAN_BUFFER,    // $16
    CONFIG.WEIGHTS.ROAD_CONNECTIVITY,   // $17
  ];
}

// ============================================================================
// CORE SCORING
// ============================================================================

async function computeScore(geomExpr, params) {
  // Generate the target geometry as WKT first
  const geomSql = `SELECT ST_AsText(${geomExpr}) AS wkt`;
  const geomResult = await db.query(geomSql, params);
  const geomWKT = geomResult.rows[0].wkt;
  
  // Run the scoring query with the WKT geometry
  const sql = buildScoreQuery();
  const queryParams = getQueryParams(geomWKT);
  
  const result = await db.query(sql, queryParams);
  return result.rows[0];
}

// ============================================================================
// RESPONSE FORMATTING
// ============================================================================

function getGrade(score) {
  if (score >= 85) return 'A - Excellent';
  if (score >= 70) return 'B - Good';
  if (score >= 55) return 'C - Moderate';
  if (score >= 40) return 'D - Below Average';
  return 'F - Poor';
}

function getConfidence(row) {
  let c = 100;
  if (parseInt(row.total_population) === 0) c -= 30;
  if (parseInt(row.nearby_schools_count) === 0) c -= 20;
  if (!row.nearest_road_type || row.nearest_road_type === 'none') c -= 25;
  if (parseFloat(row.isochrone_area_km2) === 0) c -= 15;
  return Math.max(0, c);
}

function formatScoreResponse(rawRow, coordinates = null, school = null) {
  const response = {
    score: {
      final_score: parseFloat(rawRow.final_score),
      grade: getGrade(parseFloat(rawRow.final_score)),
      confidence: getConfidence(rawRow),
      sub_scores: {
        demographic_analysis: {
          weight: CONFIG.WEIGHTS.POPULATION_DENSITY + CONFIG.WEIGHTS.TARGET_DEMOGRAPHICS,
          population_density: {
            score: parseFloat(rawRow.population_density_score),
            weight: CONFIG.WEIGHTS.POPULATION_DENSITY,
            label: "Population Density",
            raw_value: {
              total_population: parseInt(rawRow.total_population) || 0,
              analysis_area_km2: parseFloat(rawRow.analysis_area_km2),
              density_per_km2: Math.round((parseInt(rawRow.total_population) || 0) / parseFloat(rawRow.analysis_area_km2))
            }
          },
          target_demographics: {
            score: parseFloat(rawRow.target_demographics_score),
            weight: CONFIG.WEIGHTS.TARGET_DEMOGRAPHICS,
            label: "Target Demographics (6-11 years)",
            raw_value: {
              school_age_population: parseInt(rawRow.school_age_population) || 0,
              baseline: CONFIG.SCHOOL_AGE_BASELINE
            }
          }
        },
        infrastructure_capacity: {
          weight: CONFIG.WEIGHTS.INFRASTRUCTURE_SATURATION,
          school_saturation: {
            score: parseFloat(rawRow.infrastructure_score),
            weight: CONFIG.WEIGHTS.INFRASTRUCTURE_SATURATION,
            label: "School Saturation Analysis",
            raw_value: {
              nearby_active_schools: parseInt(rawRow.nearby_schools_count) || 0,
              average_saturation_ratio: parseFloat(rawRow.avg_saturation_ratio) || 0,
              search_radius_m: CONFIG.BUFFER_SCHOOL_SEARCH
            }
          }
        },
        spatial_accessibility: {
          weight: CONFIG.WEIGHTS.ISOCHRONE_ACCESS + CONFIG.WEIGHTS.EUCLIDEAN_BUFFER + CONFIG.WEIGHTS.ROAD_CONNECTIVITY,
          isochrone_accessibility: {
            score: parseFloat(rawRow.isochrone_access_score),
            weight: CONFIG.WEIGHTS.ISOCHRONE_ACCESS,
            label: "10-minute Walking Isochrone",
            raw_value: {
              reachable_area_km2: parseFloat(rawRow.isochrone_area_km2) || 0,
              walk_distance_m: CONFIG.ISOCHRONE_WALK_DISTANCE
            }
          },
          euclidean_buffer: {
            score: parseFloat(rawRow.euclidean_buffer_score),
            weight: CONFIG.WEIGHTS.EUCLIDEAN_BUFFER,
            label: "500m Coverage Area",
            raw_value: { buffer_radius_m: CONFIG.BUFFER_EUCLIDEAN }
          },
          road_connectivity: {
            score: parseFloat(rawRow.road_connectivity_score),
            weight: CONFIG.WEIGHTS.ROAD_CONNECTIVITY,
            label: "Pedestrian Road Access",
            raw_value: {
              nearest_road_type: rawRow.nearest_road_type || 'none',
              nearest_road_distance_m: parseFloat(rawRow.nearest_road_distance_m) || -1
            }
          }
        }
      }
    },
    metadata: {
      scoring_method: "AHP Weighted Overlay",
      coordinate_system: `UTM Zone 32N (EPSG:${CONFIG.SRID_UTM})`,
      computed_at: new Date().toISOString()
    }
  };
  
  if (coordinates) response.coordinates = coordinates;
  if (school) response.school = school;
  return response;
}

// ============================================================================
// VALIDATION
// ============================================================================

function isValidCoordinate(lon, lat) {
  return typeof lon === 'number' && typeof lat === 'number' &&
         !isNaN(lon) && !isNaN(lat) &&
         lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;
}

function isInAlgeria(lon, lat) {
  return lat >= CONFIG.BOUNDS.latMin && lat <= CONFIG.BOUNDS.latMax &&
         lon >= CONFIG.BOUNDS.lonMin && lon <= CONFIG.BOUNDS.lonMax;
}

// ============================================================================
// ROUTES
// ============================================================================

router.get('/test', async (req, res) => {
  try {
    const testLon = 6.625, testLat = 36.315;
    const geomExpr = `ST_Transform(ST_SetSRID(ST_MakePoint(${testLon}, ${testLat}), ${CONFIG.SRID_WGS84}), ${CONFIG.SRID_UTM})`;
    const rawScore = await computeScore(geomExpr, []);
    
    res.json({
      success: true,
      test_location: { lon: testLon, lat: testLat },
      score: parseFloat(rawScore.final_score),
      grade: getGrade(parseFloat(rawScore.final_score))
    });
  } catch (err) {
    console.error('Test error:', err);
    res.status(500).json({ error: err.message, stack: err.stack });
  }
});

router.post('/coordinate', async (req, res) => {
  const { lon, lat } = req.body;
  
  if (!isValidCoordinate(lon, lat)) {
    return res.status(400).json({ error: 'Invalid WGS84 coordinates' });
  }
  if (!isInAlgeria(lon, lat)) {
    return res.status(400).json({ error: 'Coordinates outside Algeria' });
  }
  
  try {
    const geomExpr = `ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), ${CONFIG.SRID_WGS84}), ${CONFIG.SRID_UTM})`;
    const rawScore = await computeScore(geomExpr, [lon, lat]);
    res.json(formatScoreResponse(rawScore, { lon, lat }));
  } catch (err) {
    console.error('Coordinate error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/school/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid school ID' });
  }
  
  try {
    const schoolRes = await db.query(`
      SELECT school_id, nom, capacite_max, eleves_inscrits, classification, actif,
             ST_X(ST_Transform(geom, ${CONFIG.SRID_WGS84})) AS lon,
             ST_Y(ST_Transform(geom, ${CONFIG.SRID_WGS84})) AS lat
      FROM app_data.primary_school WHERE school_id = $1
    `, [id]);
    
    if (schoolRes.rows.length === 0) {
      return res.status(404).json({ error: `School ${id} not found` });
    }
    
    const school = schoolRes.rows[0];
    if (school.actif) {
      return res.status(400).json({
        error: 'Active school cannot be evaluated as candidate',
        school_id: id,
        is_competitor: true
      });
    }
    
    const geomExpr = `(SELECT geom FROM app_data.primary_school WHERE school_id = $1)`;
    const rawScore = await computeScore(geomExpr, [id]);
    
    const schoolData = {
      id: school.school_id,
      name: school.nom,
      capacite_max: parseInt(school.capacite_max),
      eleves_inscrits: parseInt(school.eleves_inscrits),
      classification: school.classification,
      is_active: school.actif,
      coordinates: { lon: parseFloat(school.lon), lat: parseFloat(school.lat) }
    };
    
    res.json(formatScoreResponse(rawScore, schoolData.coordinates, schoolData));
  } catch (err) {
    console.error('School error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;