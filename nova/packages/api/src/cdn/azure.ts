import { logger } from '@librechat/data-schemas';
import { DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity';
import type { ContainerClient, BlobServiceClient } from '@azure/storage-blob';
import { isEnabled } from '~/utils';

let blobServiceClient: BlobServiceClient | null = null;
let azureWarningLogged = false;

const getManagedIdentityClientId = (): string | undefined =>
  process.env.AZURE_CLIENT_ID || process.env.AZURE_STORAGE_MANAGED_IDENTITY_CLIENT_ID;

/**
 * Initializes the Azure Blob Service client.
 * Managed identity is used when AZURE_USE_MANAGED_IDENTITY is true, or when no
 * connection string is configured. Connection strings are only used when managed
 * identity is not requested.
 * Note: Container creation (and its public access settings) is handled later in the CRUD functions.
 * @returns The initialized client, or null if the required configuration is missing.
 */
export const initializeAzureBlobService = async (): Promise<BlobServiceClient | null> => {
  if (blobServiceClient) {
    return blobServiceClient;
  }

  const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
  const useManagedIdentity = isEnabled(process.env.AZURE_USE_MANAGED_IDENTITY);

  if (connectionString && !useManagedIdentity) {
    const { BlobServiceClient: AzureBlobServiceClient } = await import('@azure/storage-blob');
    blobServiceClient = AzureBlobServiceClient.fromConnectionString(connectionString);
    logger.info('Azure Blob Service initialized using connection string');
    return blobServiceClient;
  }

  const accountName = process.env.AZURE_STORAGE_ACCOUNT_NAME;
  if (!accountName) {
    if (!azureWarningLogged) {
      logger.error(
        '[initializeAzureBlobService] Azure Blob Service not initialized. AZURE_STORAGE_ACCOUNT_NAME is required for managed identity, and no connection string was used.',
      );
      azureWarningLogged = true;
    }
    return null;
  }

  const managedIdentityClientId = getManagedIdentityClientId();
  const credential =
    useManagedIdentity || managedIdentityClientId
      ? new ManagedIdentityCredential({ clientId: managedIdentityClientId })
      : new DefaultAzureCredential();
  const url = `https://${accountName}.blob.core.windows.net`;
  const { BlobServiceClient: AzureBlobServiceClient } = await import('@azure/storage-blob');
  blobServiceClient = new AzureBlobServiceClient(url, credential);
  logger.info(
    `Azure Blob Service initialized using Managed Identity${
      managedIdentityClientId ? ` (${managedIdentityClientId})` : ''
    }`,
  );
  return blobServiceClient;
};

/**
 * Retrieves the Azure ContainerClient for the given container name.
 * @param [containerName=process.env.AZURE_CONTAINER_NAME || 'files'] - The container name.
 * @returns The Azure ContainerClient.
 */
export const getAzureContainerClient = async (
  containerName: string = process.env.AZURE_CONTAINER_NAME || 'files',
): Promise<ContainerClient | null> => {
  const serviceClient = await initializeAzureBlobService();
  return serviceClient ? serviceClient.getContainerClient(containerName) : null;
};
