const bcrypt = require('bcryptjs');
const config = require('../config');
const { createStore } = require('./store');

async function seedDatabase(store) {
  await store.upsertMatch({
    id: 'demo',
    title: 'India vs Australia — T20 Live Demo',
    team_a: 'India',
    team_b: 'Australia',
    format: 'T20',
    venue: 'Wankhede Stadium, Mumbai',
    status: 'live',
  });

  const existingAdmin = await store.findUserByEmail(config.adminEmail);
  if (!existingAdmin) {
    const hash = await bcrypt.hash(config.adminPassword, 10);
    await store.createUser({
      email: config.adminEmail,
      passwordHash: hash,
      name: 'Match Admin',
      role: 'admin',
    });
  }

  const existingFan = await store.findUserByEmail(config.fanEmail);
  if (!existingFan) {
    const hash = await bcrypt.hash(config.fanPassword, 10);
    await store.createUser({
      email: config.fanEmail,
      passwordHash: hash,
      name: 'Rohit Fan',
      role: 'fan',
    });
  }
}

if (require.main === module) {
  (async () => {
    const store = await createStore(config.databaseUrl);
    await seedDatabase(store);
    console.log('[Seed] Done: demo match, admin & fan accounts ready.');
    process.exit(0);
  })();
}

module.exports = { seedDatabase };
