const express = require('express');
const router = express.Router();
const db = require('../db');

/**
 * Core scoring SQL — accepts a geometry expression string.
 * Returns a detailed AHP Weighted Overlay score breakdown + final score (0–100).
 * PS-SIG: Primary School Placement Analysis for Ali Mendjeli, Algeria
 */
async function computeScore(geomExpr, params) {
  try {
    console.log('computeScore called with geomExpr:', geomExpr, 'params:', params);
    
    // Simplified scoring query to isolate issues
    const sql = `
      WITH target AS (
        SELECT ${geomExpr} AS geom
      ),
      basic_scores AS (
        SELECT 
          -- Simple population density score
          COALESCE(
            (SELECT LEAST(100, (COALESCE(SUM(p.population), 0) / 10000.0) * 100)
             FROM app_data.population p
             JOIN app_data.zone z ON p."UV" = z.nom_uv
             CROSS JOIN target t
             WHERE ST_Intersects(ST_Buffer(t.geom, 500), z.geom)
             LIMIT 1), 0
          ) AS population_density_score,
          
          -- Simple target demographics score
          COALESCE(
            (SELECT LEAST(100, (COALESCE(SUM(p."Pop 06-11"), 0) / 500.0) * 100)
             FROM app_data.population p
             JOIN app_data.zone z ON p."UV" = z.nom_uv
             CROSS JOIN target t
             WHERE ST_Intersects(ST_Buffer(t.geom, 500), z.geom)
             LIMIT 1), 0
          ) AS target_demographics_score,
          
          -- Simple infrastructure score
          COALESCE(
            (SELECT LEAST(100, AVG(CASE WHEN s.capacite_max > 0 THEN (s.eleves_inscrits::NUMERIC / s.capacite_max) ELSE 0 END) * 100)
             FROM app_data.primary_school s
             CROSS JOIN target t
             WHERE s.actif = TRUE AND ST_DWithin(s.geom, t.geom, 2000)
             LIMIT 3), 50
          ) AS infrastructure_score,
          
          -- Isochrone / Accessibility score (based on pedestrian road length within 500m)
          COALESCE(
            (SELECT LEAST(100, (COALESCE(SUM(ST_Length(ST_Intersection(r.geom, ST_Buffer(t.geom, 500)))), 0) / 5000.0) * 100)
             FROM app_data.road_network r
             CROSS JOIN target t
             WHERE r.accessible_pieton = TRUE 
               AND ST_Intersects(r.geom, ST_Buffer(t.geom, 500))), 0
          ) AS isochrone_access_score,
          
          -- Road connectivity score (based on distance to nearest pedestrian road)
          COALESCE(
            (SELECT GREATEST(0, 100 - (COALESCE(MIN(ST_Distance(r.geom, t.geom)), 500) / 500.0) * 100)
             FROM app_data.road_network r
             CROSS JOIN target t
             WHERE r.accessible_pieton = TRUE 
               AND ST_DWithin(r.geom, t.geom, 500)), 0
          ) AS road_connectivity_score
        FROM target t
        LIMIT 1
      )
      
      SELECT 
        bs.population_density_score,
        bs.target_demographics_score, 
        bs.infrastructure_score,
        bs.isochrone_access_score,
        bs.road_connectivity_score,
        
        -- Simplified final score
        LEAST(100, GREATEST(0,
          (bs.population_density_score * 0.05) +
          (bs.target_demographics_score * 0.30) +
          (bs.infrastructure_score * 0.25) +
          (bs.isochrone_access_score * 0.25) +
          (bs.road_connectivity_score * 0.15)
        ))::NUMERIC(5,2) AS final_score
      FROM basic_scores bs
    `;
    
    const result = await db.query(sql, params);
    console.log('computeScore query executed successfully');
    return result;
  } catch (err) {
    console.error('computeScore SQL error:', {
      message: err.message,
      stack: err.stack,
      geomExpr: geomExpr,
      params: params
    });
    throw err;
  }
}

/**
 * GET /api/score/test
 * Simple test endpoint to verify scoring functionality
 */
router.get('/test', async (req, res) => {
  try {
    // Test with Constantine coordinates
    const result = await computeScore('ST_Transform(ST_SetSRID(ST_MakePoint(6.625, 36.315), 4326), 32632)', []);
    return res.json({
      success: true,
      message: 'Scoring system test successful',
      score: parseFloat(result.rows[0]?.final_score || 0)
    });
  } catch (err) {
    console.error('Score test error:', err);
    return res.status(500).json({ error: 'Scoring test failed', details: err.message });
  }
});

/**
 * POST /api/score/coordinate
 * Body: { lon: number, lat: number }
 */
router.post('/coordinate', async (req, res) => {
  const { lon, lat } = req.body;

  if (!lon || !lat || isNaN(lon) || isNaN(lat)) {
    return res.status(400).json({ error: 'lon and lat (WGS84) are required numeric values.' });
  }

  // Clamp to approximate Algeria bounding box
  if (lat < 18 || lat > 38 || lon < -9 || lon > 12) {
    return res.status(400).json({ error: 'Coordinates appear to be outside Algeria.' });
  }

  try {
    // Transform WGS84 → UTM 32N (SRID 32632)
    const geomExpr = `ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), 4326), 32632)`;
    const result = await computeScore(geomExpr, [lon, lat]);

    const row = result.rows[0];
    return res.json({
      coordinates: { lon, lat },
      score: {
        final_score: parseFloat(row.final_score),
        sub_scores: {
          demographic_analysis: {
            population_density: {
              score: parseFloat(row.population_density_score),
              weight: 0.05,
              label: "Population Density"
            },
            target_demographics: {
              score: parseFloat(row.target_demographics_score),
              weight: 0.30,
              label: "Target Demographics (6-11 years)"
            }
          },
          infrastructure_capacity: {
            surcharge_saturation: {
              score: parseFloat(row.infrastructure_score),
              weight: 0.25,
              label: "School Saturation Analysis"
            }
          },
          spatial_accessibility: {
            isochrone_accessibility: {
              score: parseFloat(row.isochrone_access_score),
              weight: 0.25,
              label: "10-minute Walking Isochrone"
            },
            road_connectivity: {
              score: parseFloat(row.road_connectivity_score),
              weight: 0.15,
              label: "Réseau Routier"
            }
          }
        }
      },
    });
  } catch (err) {
    console.error('Score coordinate error details:', {
      message: err.message,
      stack: err.stack,
      query: 'computeScore function failed',
      coordinates: { lon, lat }
    });
    return res.status(500).json({ error: 'Internal server error during scoring.' });
  }
});

/**
 * GET /api/score/school/:id
 * Score an existing inactive primary school by its ID
 */
router.get('/school/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid school ID.' });

  try {
    console.log('School scoring request for ID:', id);
    
    // First fetch the school info
    const schoolRes = await db.query(
      `SELECT school_id, nom, capacite_max, eleves_inscrits, classification, actif,
              ST_X(ST_Transform(geom, 4326)) AS lon,
              ST_Y(ST_Transform(geom, 4326)) AS lat
       FROM app_data.primary_school
       WHERE school_id = $1`,
      [id]
    );

    if (schoolRes.rows.length === 0) {
      console.log('School not found for ID:', id);
      return res.status(404).json({ error: `School with ID ${id} not found.` });
    }

    const school = schoolRes.rows[0];
    console.log('Found school:', { id: school.school_id, name: school.nom, actif: school.actif });

    if (school.actif) {
      console.log('School is active, cannot score:', id);
      return res.status(400).json({
        error: 'This school is an existing active competitor and cannot be evaluated as a potential site.',
        school_id: id,
        is_competitor: true,
      });
    }

    // Score using the school's own geometry
    console.log('Starting score computation for school ID:', id);
    const geomExpr = `(SELECT geom FROM app_data.primary_school WHERE school_id = $1)`;
    const scoreResult = await computeScore(geomExpr, [id]);
    console.log('Score computation completed for school ID:', id);
    const row = scoreResult.rows[0];

    return res.json({
      school: {
        id: school.school_id,
        name: school.nom,
        capacite_max: parseFloat(school.capacite_max),
        eleves_inscrits: parseFloat(school.eleves_inscrits),
        classification: school.classification,
        is_active: school.actif,
        coordinates: { lon: parseFloat(school.lon), lat: parseFloat(school.lat) },
      },
      score: {
        final_score: parseFloat(row.final_score),
        sub_scores: {
          demographic_analysis: {
            population_density: {
              score: parseFloat(row.population_density_score),
              weight: 0.05,
              label: "Population Density"
            },
            target_demographics: {
              score: parseFloat(row.target_demographics_score),
              weight: 0.30,
              label: "Target Demographics (6-11 years)"
            }
          },
          infrastructure_capacity: {
            surcharge_saturation: {
              score: parseFloat(row.infrastructure_score),
              weight: 0.25,
              label: "School Saturation Analysis"
            }
          },
          spatial_accessibility: {
            isochrone_accessibility: {
              score: parseFloat(row.isochrone_access_score),
              weight: 0.25,
              label: "10-minute Walking Isochrone"
            },
            road_connectivity: {
              score: parseFloat(row.road_connectivity_score),
              weight: 0.15,
              label: "Réseau Routier"
            }
          }
        }
      },
    });
  } catch (err) {
    console.error('Score school error details:', {
      message: err.message,
      stack: err.stack,
      query: 'school scoring endpoint failed',
      school_id: id,
      school_info: school || 'not found'
    });
    return res.status(500).json({ error: 'Internal server error during school scoring.' });
  }
});

module.exports = router;
