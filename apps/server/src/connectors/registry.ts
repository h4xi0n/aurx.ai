import { ConnectorRegistry } from '@aurx/core/adapters';
import { GitHubConnector } from './githubConnector.js';
import { GoogleDriveConnector } from './googleDriveConnector.js';

export function createDefaultConnectorRegistry(options?: {
  github?: GitHubConnector;
  googleDrive?: GoogleDriveConnector;
}): ConnectorRegistry {
  const registry = new ConnectorRegistry();
  registry.register(options?.github ?? new GitHubConnector());
  registry.register(options?.googleDrive ?? new GoogleDriveConnector());
  return registry;
}
