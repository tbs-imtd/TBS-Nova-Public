import cleanupUser from './cleanupUser';
import { getE2EUser } from './user';

async function globalTeardown() {
  if (process.env.E2E_USE_MEMORY_MONGO === 'true') {
    return;
  }

  try {
    await cleanupUser(getE2EUser());
  } catch (error) {
    console.error('Error:', error);
  }
}

export default globalTeardown;
