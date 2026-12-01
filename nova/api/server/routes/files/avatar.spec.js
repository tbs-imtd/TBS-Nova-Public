const path = require('path');
const express = require('express');
const request = require('supertest');

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('~/server/services/Files/process', () => ({
  filterFile: jest.fn(),
}));

jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: jest.fn(),
}));

jest.mock('~/server/services/Files/images/avatar', () => ({
  resizeAvatar: jest.fn(),
}));

jest.mock('~/server/utils/getFileStrategy', () => ({
  getFileStrategy: jest.fn(),
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    promises: {
      ...actualFs.promises,
      readFile: jest.fn(),
      unlink: jest.fn().mockResolvedValue(undefined),
    },
  };
});

const fs = require('fs');
const { filterFile } = require('~/server/services/Files/process');
const router = require('./avatar');

describe('POST /files/images/avatar', () => {
  const uploadsPath = path.resolve('test-uploads');
  const userId = 'user-1';
  const uploadPath = path.join(uploadsPath, 'temp', userId, 'avatar.png');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('deletes the temporary upload when avatar validation fails', async () => {
    filterFile.mockImplementationOnce(() => {
      throw new Error('Unsupported file type');
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: userId };
      req.file = {
        path: uploadPath,
        filename: 'avatar.png',
        originalname: 'avatar.png',
        mimetype: 'image/png',
      };
      req.config = { paths: { uploads: uploadsPath } };
      next();
    });
    app.use('/files/images/avatar', router);

    const response = await request(app).post('/files/images/avatar');

    expect(response.status).toBe(500);
    expect(fs.promises.unlink).toHaveBeenCalledWith(uploadPath);
    expect(fs.promises.readFile).not.toHaveBeenCalled();
  });
});
