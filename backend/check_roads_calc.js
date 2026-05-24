const db = require('./src/db');

async function check() {
  try {
    const res = await db.query(`
      WITH target AS (
        SELECT ST_Transform(ST_SetSRID(ST_MakePoint(6.554, 36.248), 4326), 32632) AS geom
      )
      SELECT 
        (SELECT COALESCE(SUM(ST_Length(ST_Intersection(r.geom, ST_Buffer(t.geom, 500)))), 0)
         FROM app_data.road_network r
         CROSS JOIN target t
         WHERE r.accessible_pieton = TRUE 
           AND ST_Intersects(r.geom, ST_Buffer(t.geom, 500))) AS road_length_500m,
           
        (SELECT COALESCE(MIN(ST_Distance(r.geom, t.geom)), 1000)
         FROM app_data.road_network r
         CROSS JOIN target t
         WHERE r.accessible_pieton = TRUE 
           AND ST_DWithin(r.geom, t.geom, 1000)) AS min_road_distance
      FROM target t;
    `);
    console.log('Results:', res.rows);
  } catch (e) {
    console.error(e);
  } finally {
    process.exit();
  }
}

check();
