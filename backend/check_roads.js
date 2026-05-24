const db = require('./src/db');

async function check() {
  try {
    const res1 = await db.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'app_data' AND table_name = 'road_network';
    `);
    console.log('road_network:', res1.rows);
    
    const res2 = await db.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'app_data' AND table_name = 'accessibility_zone';
    `);
    console.log('accessibility_zone:', res2.rows);
  } catch (e) {
    console.error(e);
  } finally {
    process.exit();
  }
}

check();
