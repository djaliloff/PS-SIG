const db = require('./src/db');

async function testGeom() {
  const queries = {
    'population': 'SELECT ST_SRID(geom) FROM app_data.population LIMIT 1',
    'road_network': 'SELECT ST_SRID(geom) FROM app_data.road_network LIMIT 1',
    'primary_school': 'SELECT ST_SRID(geom) FROM app_data.primary_school LIMIT 1',
    'buffer_zone': 'SELECT ST_SRID(geom) FROM app_data.buffer_zone LIMIT 1',
    'accessibility_zone': 'SELECT ST_SRID(geom) FROM app_data.accessibility_zone LIMIT 1'
  };
  
  for (const [name, query] of Object.entries(queries)) {
    try {
      const res = await db.query(query);
      console.log(name, 'SRID:', res.rows[0]?.st_srid);
    } catch(e) {
      console.log(name, 'Error:', e.message);
    }
  }
  process.exit();
}
testGeom();
