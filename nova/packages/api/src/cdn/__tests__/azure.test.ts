jest.mock('@azure/identity', () => ({
  DefaultAzureCredential: jest.fn(),
  ManagedIdentityCredential: jest.fn(),
}));
jest.mock('@azure/storage-blob', () => ({ BlobServiceClient: jest.fn() }));

const environmentKeys = [
  'AZURE_STORAGE_CONNECTION_STRING',
  'AZURE_STORAGE_ACCOUNT_NAME',
  'AZURE_USE_MANAGED_IDENTITY',
  'AZURE_CLIENT_ID',
  'AZURE_STORAGE_MANAGED_IDENTITY_CLIENT_ID',
  'AZURE_TOKEN_CREDENTIALS',
] as const;
const previousEnvironment = new Map(environmentKeys.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of environmentKeys) {
    delete process.env[key];
  }
  process.env.AZURE_STORAGE_ACCOUNT_NAME = 'fixturestorage';
});
afterEach(() => {
  for (const key of environmentKeys) {
    const value = previousEnvironment.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

it('honours storage managed identity when the application selects Azure CLI credentials', async () => {
  process.env.AZURE_USE_MANAGED_IDENTITY = 'true';
  process.env.AZURE_TOKEN_CREDENTIALS = 'AzureCliCredential';
  await jest.isolateModulesAsync(async () => {
    const { initializeAzureBlobService } = await import('../azure');
    const { DefaultAzureCredential, ManagedIdentityCredential } = await import('@azure/identity');
    const { BlobServiceClient } = await import('@azure/storage-blob');
    await initializeAzureBlobService();
    expect(DefaultAzureCredential).not.toHaveBeenCalled();
    expect(ManagedIdentityCredential).toHaveBeenCalledTimes(1);
    expect(BlobServiceClient).toHaveBeenCalledWith(
      'https://fixturestorage.blob.core.windows.net',
      expect.any(ManagedIdentityCredential),
    );
    expect(process.env.AZURE_TOKEN_CREDENTIALS).toBe('AzureCliCredential');
  });
});

it('preserves the default credential chain when managed identity is not requested', async () => {
  process.env.AZURE_USE_MANAGED_IDENTITY = 'false';
  await jest.isolateModulesAsync(async () => {
    const { initializeAzureBlobService } = await import('../azure');
    const { DefaultAzureCredential, ManagedIdentityCredential } = await import('@azure/identity');
    await initializeAzureBlobService();
    expect(DefaultAzureCredential).toHaveBeenCalledTimes(1);
    expect(ManagedIdentityCredential).not.toHaveBeenCalled();
  });
});

it('preserves an explicitly configured storage identity', async () => {
  process.env.AZURE_STORAGE_MANAGED_IDENTITY_CLIENT_ID = 'fixture-managed-identity';
  await jest.isolateModulesAsync(async () => {
    const { initializeAzureBlobService } = await import('../azure');
    const { ManagedIdentityCredential } = await import('@azure/identity');
    await initializeAzureBlobService();
    expect(ManagedIdentityCredential).toHaveBeenCalledWith({
      clientId: 'fixture-managed-identity',
    });
  });
});
