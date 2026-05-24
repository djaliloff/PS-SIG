const express = require('express');
const router = express.Router();
const db = require('../db');

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
  SRID_WGS84: 4326,
  SRID_UTM: 32632,

  // Spatial radii (metres)
  BUFFER_POPULATION: 500,   // Population lookup radius
  BUFFER_SCHOOL_SEARCH: 2000,  // Nearest active-school search radius
  BUFFER_ROAD_SEARCH: 500,   // Road connectivity lookup radius
  WALK_DISTANCE: 600,   // ~10–15 min walk for a child at 1.0 m/s

  // Normalisation baselines
  POPULATION_DENSITY_CAP: 10000, // people/km² → 100 pts
  SCHOOL_AGE_BASELINE: 600,   // "Pop 06-11" children in buffer → 100 pts
  ROAD_REFERENCE_LENGTH: 5000,  // m of walkable roads → 100 pts

  // ── AHP WEIGHTS ─────────────────────────────────────────────────────────────
  // Criterion                 Weight   Rationale
  // Target Demographics       0.30     Where are the school-age children?
  // School Saturation         0.25     Overcrowded existing schools = urgent need
  // Isochrone Accessibility   0.20     10-min walk coverage + service gaps
  // Road Connectivity         0.15     Safe road access by type & proximity
  // Population Density        0.10     General density context
  // ────────────────────────────────────────────────────────────────────────────
  WEIGHTS: {
    TARGET_DEMOGRAPHICS: 0.30,
    INFRASTRUCTURE_SATURATION: 0.25,
    ISOCHRONE_ACCESS: 0.20,
    ROAD_CONNECTIVITY: 0.15,
    POPULATION_DENSITY: 0.10,
  },

  // Road-type score caps (voisinage = safest for children)
  ROAD: {
    VOISINAGE_MAX_DIST: 150,
    VOISINAGE_SCORE: 100,
    SECONDAIRE_MAX_DIST: 300,
    SECONDAIRE_SCORE: 70,
    PRINCIPALE_MAX_DIST: 400,
    PRINCIPALE_SCORE: 40,
  },

  BOUNDS: { latMin: 18, latMax: 38, lonMin: -9, lonMax: 12 },
};

// Validate weights sum
const weightSum = Object.values(CONFIG.WEIGHTS).reduce((a, b) => a + b, 0);
if (Math.abs(weightSum - 1.0) > 0.001) {
  throw new Error(`AHP weights must sum to 1.0 — got ${weightSum.toFixed(4)}`);
}

// ============================================================================
// CORE SQL
// ============================================================================

/**
 * Build the full parameterised scoring query.
 *
 * ACTUAL column mapping (confirmed from pgAdmin screenshots):
 *   app_data.population  : id, geom, fid, "UV", population (bigint), "Pop 06-11" (numeric)
 *   app_data.zone        : zone_id (starts at 21), nom_uv, surface_area, geom
 *   app_data.primary_school: school_id, nom, capacite_max, eleves_inscrits, classification, geom, actif
 *   app_data.road_network: road_id, type (varchar50), vitesse_pieton_estimee, accessible_pieton, geom
 *   app_data.buffer_zone : buffer_id, school_id, rayon_metres, geom  [113 rows — one per active school]
 *   app_data.accessibility_zone: access_id, school_id, temps_marche_max, distance_reelle_max, geom [6 rows]
 *
 * Parameter slots:
 *   $1  BUFFER_POPULATION          500 m
 *   $2  BUFFER_SCHOOL_SEARCH       2000 m
 *   $3  WALK_DISTANCE              600 m
 *   $4  Geometry WKT               (candidate site)
 *   $5  POPULATION_DENSITY_CAP     10000
 *   $6  SCHOOL_AGE_BASELINE        600
 *   $7  ROAD_REFERENCE_LENGTH      5000
 *   $8  BUFFER_ROAD_SEARCH         500 m
 *   $9  ROAD.VOISINAGE_MAX_DIST    150 m
 *   $10 ROAD.VOISINAGE_SCORE       100
 *   $11 ROAD.SECONDAIRE_MAX_DIST   300 m
 *   $12 ROAD.SECONDAIRE_SCORE      70
 *   $13 ROAD.PRINCIPALE_MAX_DIST   400 m
 *   $14 ROAD.PRINCIPALE_SCORE      40
 *   $15 W.TARGET_DEMOGRAPHICS      0.30
 *   $16 W.INFRASTRUCTURE_SATURATION 0.25
 *   $17 W.ISOCHRONE_ACCESS         0.20
 *   $18 W.ROAD_CONNECTIVITY        0.15
 *   $19 W.POPULATION_DENSITY       0.10
 */
function buildScoreQuery() {
  return `
    WITH target AS (
      SELECT ST_SetSRID($4::geometry, 32632) AS geom
    ),

    -- ── 1. DEMOGRAPHIC ANALYSIS ───────────────────────────────────────────────
    -- The population table has its OWN geometry column (p.geom = UV polygon).
    -- We join directly with a spatial intersection — no zone table needed.
    -- Actual columns: p.population (total), p."Pop 06-11" (school-age 6–11 yr)
    population_stats AS (
      SELECT
        COALESCE(SUM(p.population),          0) AS total_pop,
        COALESCE(SUM(p."Pop 06-11"),         0) AS school_age_pop,
        GREATEST(0.0001,
          COALESCE(
            SUM(ST_Area(ST_Intersection(ST_Buffer(t.geom, $1), ST_SetSRID(p.geom, 32632)))) / 1000000.0,
            ST_Area(ST_Buffer(t.geom, $1)) / 1000000.0
          )
        ) AS buffer_area_km2
      FROM target t
      LEFT JOIN app_data.population p
             ON ST_Intersects(ST_Buffer(t.geom, $1), ST_SetSRID(p.geom, 32632))
      GROUP BY t.geom
    ),

    -- ── 2. SCHOOL SATURATION ──────────────────────────────────────────────────
    -- Find up to 3 nearest ACTIVE schools within 2 km.
    -- Score logic based on classification:
    --   • 'Overcrowded Shools' → 1.0 (strong need for new school)
    --   • 'Balanced'           → 0.5
    --   • 'Underutilized'      → 0.0
    --   • No schools found     → 1.0 (area completely underserved, max score)
    school_saturation AS (
      SELECT
        s.school_id,
        s.classification,
        CASE
          WHEN s.classification = 'Overcrowded Shools' THEN 1.0
          WHEN s.classification = 'Balanced' THEN 0.5
          WHEN s.classification IN ('Underutilized', 'Poche Vide') THEN 0.0
          ELSE (
            CASE WHEN s.capacite_max > 0 THEN LEAST(1.0, s.eleves_inscrits::NUMERIC / s.capacite_max) ELSE 0.0 END
          )
        END AS saturation_ratio
      FROM target t
      JOIN app_data.primary_school s
        ON s.actif = TRUE
       AND ST_DWithin(s.geom, t.geom, $2)
      ORDER BY ST_Distance(s.geom, t.geom)
      LIMIT 3
    ),

    -- ── 3. ROAD CONNECTIVITY ─────────────────────────────────────────────────
    -- Pick the single nearest road within 500 m.
    -- Priority: voisinage (neighbourhood) > secondaire > principale.
    -- Voisinage is safest for children; principale (arterial) is penalised.
    -- Column is "type" (varchar), NOT "road_type".
    road_analysis AS (
      SELECT
        r.type              AS road_type,
        ST_Distance(r.geom, t.geom) AS distance_m
      FROM target t
      JOIN app_data.road_network r
        ON ST_DWithin(r.geom, t.geom, $8)
       AND r.type IN ('voisinage', 'secondaire', 'principale')
      ORDER BY
        CASE r.type
          WHEN 'voisinage'  THEN 1
          WHEN 'secondaire' THEN 2
          WHEN 'principale' THEN 3
          ELSE 4
        END,
        ST_Distance(r.geom, t.geom)
      LIMIT 1
    ),

    -- ── 4. ISOCHRONE ACCESSIBILITY ────────────────────────────────────────────
    -- Combines THREE measures to produce one isochrone score:
    --
    -- Part A — Walkable road density (40% of isochrone score)
    --   Sum of pedestrian road segment lengths intersecting the walk-distance
    --   buffer around the candidate. Normalised against a 5 000 m reference.
    --   More roads reachable on foot = better site accessibility for children.
    --
    -- Part B — Buffer-zone coverage gap (30% of isochrone score)
    --   Uses app_data.buffer_zone (113 rows, 500 m circles around active schools).
    --   Fraction of the candidate's 500 m buffer NOT covered by any existing
    --   school buffer. High uncovered fraction = underserved gap = good site.
    --
    -- Part C — Accessibility-zone coverage (30% of isochrone score)
    --   Uses app_data.accessibility_zone (6 rows, pre-computed walk isochrones).
    --   If the candidate location falls OUTSIDE all existing isochrones, the
    --   area is not reached on foot from any current school → maximum need.
    isochrone_analysis AS (
      SELECT
        -- Part A: walkable road length within walk buffer
        COALESCE(
          (SELECT SUM(ST_Length(ST_Intersection(r.geom, ST_Buffer(t.geom, $3))))
           FROM app_data.road_network r
           WHERE r.accessible_pieton = TRUE
             AND ST_Intersects(r.geom, ST_Buffer(t.geom, $3))),
          0
        ) AS walkable_road_m,

        -- Part B: fraction of candidate's 500 m buffer not covered by existing buffer_zones
        -- GREATEST(0,…) guards against floating-point rounding below 0
        GREATEST(0.0,
          1.0 - COALESCE(
            ST_Area(
              ST_Intersection(
                ST_Buffer(t.geom, $1),
                COALESCE(
                  (SELECT ST_Union(bz.geom)
                   FROM app_data.buffer_zone bz
                   WHERE ST_Intersects(bz.geom, ST_Buffer(t.geom, $1))),
                  ST_GeomFromText('GEOMETRYCOLLECTION EMPTY', $10_srid)
                )
              )
            ) / NULLIF(ST_Area(ST_Buffer(t.geom, $1)), 0),
            1.0  -- default: fully uncovered when no buffer_zones nearby
          )
        ) AS buffer_gap_fraction,

        -- Part C: is the candidate inside any existing accessibility-zone (isochrone)?
        -- 1.0 = NOT inside any isochrone (gap area = high need)
        -- 0.0 = already inside an existing school's walking isochrone (served)
        CASE
          WHEN EXISTS (
            SELECT 1 FROM app_data.accessibility_zone az
            WHERE ST_Contains(az.geom, t.geom)
          ) THEN 0.0
          ELSE 1.0
        END AS isochrone_gap

      FROM target t
    ),

    -- ── 5. RAW SCORE ASSEMBLY ─────────────────────────────────────────────────
    raw_scores AS (
      SELECT
        -- (a) Population density [0–100]
        LEAST(100, GREATEST(0,
          (ps.total_pop / ps.buffer_area_km2 / $5) * 100
        )) AS population_density_raw,

        -- (b) School-age children [0–100]
        --   BASELINE = 600 children → 100 pts (a full school's worth)
        LEAST(100, GREATEST(0,
          (ps.school_age_pop::NUMERIC / $6) * 100
        )) AS target_demographics_raw,

        -- (c) School saturation [0–100]
        --   No schools within 2 km → 100 (completely underserved)
        --   Avg saturation = 1.0 (all seats filled) → 100
        --   Avg saturation = 0.5 (half-full) → 50
        COALESCE(
          (SELECT LEAST(100, AVG(saturation_ratio) * 100) FROM school_saturation),
          100.0  -- no schools found → underserved → max score
        ) AS infrastructure_saturation_raw,

        -- (d) Isochrone score [0–100] — weighted composite of A + B + C
        LEAST(100, GREATEST(0,
          (LEAST(100, ia.walkable_road_m / $7 * 100) * 0.40) +  -- Part A: walkable roads
          (ia.buffer_gap_fraction * 100                * 0.30) +  -- Part B: buffer gap
          (ia.isochrone_gap       * 100                * 0.30)    -- Part C: isochrone gap
        )) AS isochrone_raw,

        -- (e) Road connectivity [0–100]
        --   Score decays linearly with distance; cap depends on road type
        COALESCE(
          (SELECT
            CASE ra.road_type
              WHEN 'voisinage' THEN
                GREATEST(0, $10::NUMERIC * (1.0 - ra.distance_m / $9::NUMERIC))
              WHEN 'secondaire' THEN
                GREATEST(0, $12::NUMERIC * (1.0 - ra.distance_m / $11::NUMERIC))
              WHEN 'principale' THEN
                GREATEST(0, $14::NUMERIC * (1.0 - ra.distance_m / $13::NUMERIC))
              ELSE 0
            END
          FROM road_analysis ra),
          0.0
        ) AS road_connectivity_raw,

        -- Diagnostic fields passed through
        ia.walkable_road_m,
        ia.buffer_gap_fraction,
        ia.isochrone_gap

      FROM population_stats ps
      CROSS JOIN isochrone_analysis ia
    )

    -- ── 6. FINAL OUTPUT ───────────────────────────────────────────────────────
    SELECT
      ROUND(rs.population_density_raw::NUMERIC,       2) AS population_density_score,
      ROUND(rs.target_demographics_raw::NUMERIC,       2) AS target_demographics_score,
      ROUND(rs.infrastructure_saturation_raw::NUMERIC, 2) AS infrastructure_score,
      ROUND(rs.isochrone_raw::NUMERIC,                 2) AS isochrone_access_score,
      ROUND(rs.road_connectivity_raw::NUMERIC,          2) AS road_connectivity_score,

      -- Diagnostics
      ROUND(ps.total_pop::NUMERIC,          0) AS total_population,
      ROUND(ps.school_age_pop::NUMERIC,     0) AS school_age_population,
      ROUND(ps.buffer_area_km2::NUMERIC,    4) AS analysis_area_km2,
      (SELECT COUNT(*) FROM school_saturation)                                             AS nearby_schools_count,
      ROUND(COALESCE((SELECT AVG(saturation_ratio) FROM school_saturation), 0)::NUMERIC, 3) AS avg_saturation_ratio,
      (SELECT ra.road_type   FROM road_analysis ra LIMIT 1)                                AS nearest_road_type,
      ROUND(COALESCE((SELECT ra.distance_m FROM road_analysis ra LIMIT 1), -1)::NUMERIC, 1) AS nearest_road_distance_m,
      ROUND(rs.walkable_road_m::NUMERIC,        1) AS walkable_road_length_m,
      ROUND(rs.buffer_gap_fraction::NUMERIC,    3) AS buffer_gap_fraction,
      rs.isochrone_gap::INTEGER                    AS isochrone_gap,

      -- ── AHP WEIGHTED OVERLAY (0–100) ──────────────────────────────────────
      ROUND(LEAST(100, GREATEST(0,
        (rs.target_demographics_raw        * $15) +
        (rs.infrastructure_saturation_raw  * $16) +
        (rs.isochrone_raw                  * $17) +
        (rs.road_connectivity_raw          * $18) +
        (rs.population_density_raw         * $19)
      ))::NUMERIC, 2) AS final_score

    FROM raw_scores rs
    CROSS JOIN population_stats ps
  `;
}

/**
 * Map CONFIG values to the positional $N parameters.
 * NOTE: $10_srid placeholder in the SQL above is replaced with a literal SRID.
 *       The actual $10–$14 are road constants (no SRID param in the list).
 */
function buildQueryParams(geomWKT) {
  const W = CONFIG.WEIGHTS;
  const R = CONFIG.ROAD;
  return [
    CONFIG.BUFFER_POPULATION,             // $1
    CONFIG.BUFFER_SCHOOL_SEARCH,          // $2
    CONFIG.WALK_DISTANCE,                 // $3
    geomWKT,                              // $4
    CONFIG.POPULATION_DENSITY_CAP,        // $5
    CONFIG.SCHOOL_AGE_BASELINE,           // $6
    CONFIG.ROAD_REFERENCE_LENGTH,         // $7
    CONFIG.BUFFER_ROAD_SEARCH,            // $8
    R.VOISINAGE_MAX_DIST,                 // $9
    R.VOISINAGE_SCORE,                    // $10
    R.SECONDAIRE_MAX_DIST,                // $11
    R.SECONDAIRE_SCORE,                   // $12
    R.PRINCIPALE_MAX_DIST,                // $13
    R.PRINCIPALE_SCORE,                   // $14
    W.TARGET_DEMOGRAPHICS,               // $15
    W.INFRASTRUCTURE_SATURATION,         // $16
    W.ISOCHRONE_ACCESS,                  // $17
    W.ROAD_CONNECTIVITY,                 // $18
    W.POPULATION_DENSITY,                // $19
  ];
}

// ============================================================================
// CORE SCORING FUNCTION
// ============================================================================

async function computeScore(geomExpr, params) {
  // Materialise the geometry as WKT so the main query gets a plain $4::geometry.
  // The SRID literal in the isochrone subquery is injected here safely.
  const wktResult = await db.query(
    `SELECT ST_AsText(${geomExpr}) AS wkt`,
    params
  );
  const geomWKT = wktResult.rows[0]?.wkt;
  if (!geomWKT) throw new Error('Could not resolve candidate geometry — no WKT returned.');

  // Replace the placeholder literal with the actual SRID before sending to DB.
  const sql = buildScoreQuery().replace('$10_srid', CONFIG.SRID_UTM);
  const result = await db.query(sql, buildQueryParams(geomWKT));

  if (result.rows.length === 0) throw new Error('Scoring query returned no rows.');
  return result.rows[0];
}

// ============================================================================
// RESPONSE HELPERS
// ============================================================================

function getGrade(score) {
  if (score >= 80) return { letter: 'A', label: 'Highly Recommended' };
  if (score >= 60) return { letter: 'B', label: 'Recommended' };
  if (score >= 40) return { letter: 'C', label: 'Acceptable' };
  if (score >= 20) return { letter: 'D', label: 'Below Average' };
  return { letter: 'F', label: 'Not Recommended' };
}

function getConfidence(row) {
  let c = 100;
  if (parseInt(row.total_population) === 0) c -= 30;
  if (!row.nearest_road_type) c -= 25;
  if (parseInt(row.nearby_schools_count) === 0) c -= 20;
  if (parseFloat(row.walkable_road_length_m) === 0) c -= 15;
  return Math.max(0, c);
}

function formatResponse(row, coordinates = null, school = null) {
  const W = CONFIG.WEIGHTS;
  const finalScore = parseFloat(row.final_score);
  const grade = getGrade(finalScore);

  const response = {
    score: {
      final_score: finalScore,
      grade: `${grade.letter} — ${grade.label}`,
      confidence: getConfidence(row),
      sub_scores: {
        demographic_analysis: {
          weight: W.TARGET_DEMOGRAPHICS + W.POPULATION_DENSITY,
          target_demographics: {
            score: parseFloat(row.target_demographics_score),
            weight: W.TARGET_DEMOGRAPHICS,
            label: 'School-Age Children (6–11 yr) — 500 m buffer',
            raw_value: {
              school_age_population: parseInt(row.school_age_population) || 0,
              baseline_children: CONFIG.SCHOOL_AGE_BASELINE,
            },
          },
          population_density: {
            score: parseFloat(row.population_density_score),
            weight: W.POPULATION_DENSITY,
            label: 'Population Density — 500 m buffer',
            raw_value: {
              total_population: parseInt(row.total_population) || 0,
              analysis_area_km2: parseFloat(row.analysis_area_km2) || 0,
              density_per_km2: parseFloat(row.analysis_area_km2) > 0
                ? Math.round((parseInt(row.total_population) || 0) / parseFloat(row.analysis_area_km2))
                : 0,
            },
          },
        },
        infrastructure_capacity: {
          weight: W.INFRASTRUCTURE_SATURATION,
          surcharge_saturation: {
            score: parseFloat(row.infrastructure_score),
            weight: W.INFRASTRUCTURE_SATURATION,
            label: 'Existing School Saturation (nearest 3, 2 km radius)',
            raw_value: {
              nearby_active_schools: parseInt(row.nearby_schools_count) || 0,
              average_saturation_ratio: parseFloat(row.avg_saturation_ratio) || 0,
              note: parseInt(row.nearby_schools_count) === 0
                ? 'No active schools within 2 km — area completely underserved'
                : undefined,
            },
          },
        },
        spatial_accessibility: {
          weight: W.ISOCHRONE_ACCESS + W.ROAD_CONNECTIVITY,
          isochrone_accessibility: {
            score: parseFloat(row.isochrone_access_score),
            weight: W.ISOCHRONE_ACCESS,
            label: 'Isochrone Accessibility (road walk + buffer gap + isochrone gap)',
            raw_value: {
              walkable_road_length_m: parseFloat(row.walkable_road_length_m) || 0,
              walk_radius_m: CONFIG.WALK_DISTANCE,
              // Fraction of 500m buffer NOT covered by existing school buffer_zones
              buffer_gap_fraction: parseFloat(row.buffer_gap_fraction) || 0,
              buffer_gap_pct: Math.round((parseFloat(row.buffer_gap_fraction) || 0) * 100),
              // Whether the site is OUTSIDE all existing accessibility_zone isochrones
              outside_isochrones: parseInt(row.isochrone_gap) === 1,
              sub_component_weights: { road_access: '40%', buffer_gap: '30%', isochrone_gap: '30%' },
            },
          },
          road_connectivity: {
            score: parseFloat(row.road_connectivity_score),
            weight: W.ROAD_CONNECTIVITY,
            label: 'Nearest Road Access (by type & distance)',
            raw_value: {
              nearest_road_type: row.nearest_road_type || 'none',
              nearest_road_distance_m: parseFloat(row.nearest_road_distance_m) || -1,
              score_caps: {
                voisinage: CONFIG.ROAD.VOISINAGE_SCORE,
                secondaire: CONFIG.ROAD.SECONDAIRE_SCORE,
                principale: CONFIG.ROAD.PRINCIPALE_SCORE,
              },
            },
          },
        },
      },
    },
    metadata: {
      scoring_method: 'AHP Weighted Overlay — 5 criteria',
      coordinate_system: `UTM Zone 32N (EPSG:${CONFIG.SRID_UTM})`,
      weights: W,
      computed_at: new Date().toISOString(),
    },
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
    !isNaN(lon) && !isNaN(lat) && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;
}
function isInAlgeria(lon, lat) {
  const b = CONFIG.BOUNDS;
  return lat >= b.latMin && lat <= b.latMax && lon >= b.lonMin && lon <= b.lonMax;
}

// ============================================================================
// ROUTES
// ============================================================================

/** GET /api/score/test */
router.get('/test', async (req, res) => {
  const testLon = 6.625, testLat = 36.315;
  try {
    const geomExpr = `ST_Transform(ST_SetSRID(ST_MakePoint(${testLon}, ${testLat}), ${CONFIG.SRID_WGS84}), ${CONFIG.SRID_UTM})`;
    const row = await computeScore(geomExpr, []);
    const grade = getGrade(parseFloat(row.final_score));
    return res.json({
      success: true,
      test_location: { lon: testLon, lat: testLat },
      score: parseFloat(row.final_score),
      grade: `${grade.letter} — ${grade.label}`,
      confidence: getConfidence(row),
    });
  } catch (err) {
    console.error('[score/test]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

/** POST /api/score/coordinate  Body: { lon, lat } */
router.post('/coordinate', async (req, res) => {
  const { lon, lat } = req.body;
  if (!isValidCoordinate(lon, lat))
    return res.status(400).json({ error: 'lon and lat must be valid WGS84 decimal-degree numbers.' });
  if (!isInAlgeria(lon, lat))
    return res.status(400).json({ error: 'Coordinates are outside the Algeria bounding box.' });

  try {
    const geomExpr = `ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), ${CONFIG.SRID_WGS84}), ${CONFIG.SRID_UTM})`;
    const row = await computeScore(geomExpr, [lon, lat]);
    return res.json(formatResponse(row, { lon, lat }));
  } catch (err) {
    console.error('[score/coordinate]', { message: err.message, lon, lat });
    return res.status(500).json({ error: 'Scoring failed.', details: err.message });
  }
});

/** GET /api/score/school/:id */
router.get('/school/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0)
    return res.status(400).json({ error: 'School ID must be a positive integer.' });

  let school;
  try {
    const schoolRes = await db.query(
      `SELECT school_id, nom, capacite_max, eleves_inscrits, classification, actif,
              ST_X(ST_Transform(geom, ${CONFIG.SRID_WGS84})) AS lon,
              ST_Y(ST_Transform(geom, ${CONFIG.SRID_WGS84})) AS lat
       FROM app_data.primary_school WHERE school_id = $1`,
      [id]
    );

    if (schoolRes.rows.length === 0)
      return res.status(404).json({ error: `School with ID ${id} not found.` });

    school = schoolRes.rows[0];

    if (school.actif) {
      return res.status(400).json({
        error: 'Active schools cannot be evaluated as candidate sites.',
        school_id: id,
        is_competitor: true,
      });
    }

    const row = await computeScore(
      `(SELECT geom FROM app_data.primary_school WHERE school_id = $1)`,
      [id]
    );

    const schoolData = {
      id: school.school_id,
      name: school.nom,
      capacite_max: parseInt(school.capacite_max) || 0,
      eleves_inscrits: parseInt(school.eleves_inscrits) || 0,
      classification: school.classification,
      is_active: school.actif,
      coordinates: { lon: parseFloat(school.lon), lat: parseFloat(school.lat) },
    };

    return res.json(formatResponse(row, schoolData.coordinates, schoolData));
  } catch (err) {
    console.error('[score/school]', { message: err.message, id, school: school?.nom });
    return res.status(500).json({ error: 'Scoring failed.', details: err.message });
  }
});

module.exports = router;