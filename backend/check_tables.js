const db = require('./src/db');

async function check() {
  try {
    const res = await db.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'app_data';
    `);
    console.log('Tables:', res.rows);
  } catch (e) {
    console.error(e);
  } finally {
    process.exit();
  }
}

check();
