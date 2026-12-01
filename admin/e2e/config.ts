import type { User } from './types';

const localUser: User = {
  email: process.env.E2E_USER_EMAIL ?? 'testuser@example.com',
  name: process.env.E2E_USER_NAME ?? 'Test User',
  password: process.env.E2E_USER_PASSWORD ?? 'securepassword123',
};

export default localUser;
