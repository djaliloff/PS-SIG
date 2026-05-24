const express = require('express');
const router = express.Router();
const db = require('../db');

// ═══════════════════════════════════════════════
//  PRIMARY SCHOOL CRUD
// ═══════════════════════════════════════════════

/**
 * GET /api/manage/schools
 * List all primary schools (active + inactive) for management
 */
router.get('/schools', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        s.school_id             AS id,
        s.nom                 AS name,
        s.capacite_max         AS capacite_max,
        s.eleves_inscrits     AS eleves_inscrits,
        s.classification        AS classification,
        s.actif               AS actif,
        ST_X(ST_Transform(s.geom, 4326)) AS lon,
        ST_Y(ST_Transform(s.geom, 4326)) AS lat
      FROM app_data.primary_school s
      ORDER BY s.school_id
    `);
    return res.json(result.rows);
  } catch (err) {
    console.error('List schools error:', err);
    return res.status(500).json({ error: 'Could not list schools.' });
  }
});

/**
 * POST /api/manage/schools
 * Create a new primary school.
 * Body: { lon, lat, nom, capacite_max, eleves_inscrits, classification, actif }
 * lon/lat must be WGS84 (4326). We transform to 32632 server-side.
 */
router.post('/schools', async (req, res) => {
  const { lon, lat, nom = '', capacite_max = null, eleves_inscrits = 0, classification = 'non évalué', actif = false } = req.body;

  if (lon == null || lat == null || isNaN(lon) || isNaN(lat)) {
    return res.status(400).json({ error: 'lon and lat are required.' });
  }

  try {
    const result = await db.query(
      `INSERT INTO app_data.primary_school
         (nom, capacite_max, eleves_inscrits, classification, actif, geom)
       VALUES (
         $1, $2, $3, $4, $5,
         ST_Transform(ST_SetSRID(ST_MakePoint($6, $7), 4326), 32632)
       )
       RETURNING
         school_id             AS id,
         nom                  AS name,
         capacite_max          AS capacite_max,
         eleves_inscrits      AS eleves_inscrits,
         classification        AS classification,
         actif               AS actif`,
      [nom, capacite_max, eleves_inscrits, classification, actif, lon, lat]
    );
    return res.status(201).json({
      message: 'School created successfully.',
      school: { ...result.rows[0], coordinates: { lon, lat } },
    });
  } catch (err) {
    console.error('Create school error:', err);
    return res.status(500).json({ error: 'Could not create school.' });
  }
});

/**
 * PUT /api/manage/schools/:id
 * Update an existing primary school.
 * Body: { lon?, lat?, nom?, capacite_max?, eleves_inscrits?, classification?, actif? }
 */
router.put('/schools/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID.' });

  const { lon, lat, nom, capacite_max, eleves_inscrits, classification, actif } = req.body;

  try {
    // Fetch existing first
    const existing = await db.query(
      `SELECT
         school_id             AS id,
         nom                  AS name,
         capacite_max          AS capacite_max,
         eleves_inscrits      AS eleves_inscrits,
         classification        AS classification,
         actif               AS actif,
         ST_X(ST_Transform(geom, 4326)) AS lon,
         ST_Y(ST_Transform(geom, 4326)) AS lat
       FROM app_data.primary_school
       WHERE school_id = $1`,
      [id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: `School #${id} not found.` });
    }

    const current = existing.rows[0];
    const newName        = nom       !== undefined ? nom       : current.name;
    const newCapacite   = capacite_max !== undefined ? capacite_max : current.capacite_max;
    const newEleves     = eleves_inscrits !== undefined ? eleves_inscrits : current.eleves_inscrits;
    const newClass      = classification !== undefined ? classification : current.classification;
    const newActif   = actif  !== undefined ? actif  : current.actif;
    const newLon        = lon != null ? parseFloat(lon) : current.lon;
    const newLat        = lat != null ? parseFloat(lat) : current.lat;

    const result = await db.query(
      `UPDATE app_data.primary_school
       SET
         nom                  = $1,
         capacite_max          = $2,
         eleves_inscrits      = $3,
         classification        = $4,
         actif               = $5,
         geom                  = ST_Transform(ST_SetSRID(ST_MakePoint($6, $7), 4326), 32632)
       WHERE school_id = $8
       RETURNING
         school_id             AS id,
         nom                  AS name,
         capacite_max          AS capacite_max,
         eleves_inscrits      AS eleves_inscrits,
         classification        AS classification,
         actif               AS actif`,
      [newName, newCapacite, newEleves, newClass, newActif, newLon, newLat, id]
    );

    return res.json({
      message: 'School updated successfully.',
      school: { ...result.rows[0], coordinates: { lon: newLon, lat: newLat } },
    });
  } catch (err) {
    console.error('Update school error:', err);
    return res.status(500).json({ error: 'Could not update school.' });
  }
});

/**
 * DELETE /api/manage/schools/:id
 */
router.delete('/schools/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid ID.' });

  try {
    const result = await db.query(
      `DELETE FROM app_data.primary_school WHERE school_id = $1 RETURNING school_id`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: `School #${id} not found.` });
    }
    return res.json({ message: `School #${id} deleted successfully.` });
  } catch (err) {
    console.error('Delete school error:', err);
    return res.status(500).json({ error: 'Could not delete school.' });
  }
});

module.exports = router;
