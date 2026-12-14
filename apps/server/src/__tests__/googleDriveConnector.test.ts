import { describe, expect, it } from 'vitest';
import { ConnectorError } from '@aurx/core/adapters';
import { GoogleDriveConnector, extractDocxXmlText } from '../connectors/googleDriveConnector.js';
import { createDefaultConnectorRegistry } from '../connectors/registry.js';

describe('GoogleDriveConnector & ConnectorRegistry (#11)', () => {
  it('refreshes OAuth tokens, lists folder resources, fetches incremental changes, and exports docs/sheets/docx', async () => {
    let tokenRefreshed = false;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        tokenRefreshed = true;
        return new Response(JSON.stringify({ access_token: 'fresh-access-token', expires_in: 3600 }), { status: 200 });
      }
      if (url.includes('/files?')) {
        return new Response(
          JSON.stringify({
            files: [
              {
                id: 'file-1',
                name: 'Architecture Spec',
                mimeType: 'application/vnd.google-apps.document',
                modifiedTime: '2026-12-10T00:00:00Z',
                md5Checksum: 'md5-1',
              },
              {
                id: 'file-2',
                name: 'SLAs',
                mimeType: 'application/vnd.google-apps.spreadsheet',
                modifiedTime: '2026-12-10T00:00:00Z',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/changes/startPageToken')) {
        return new Response(JSON.stringify({ startPageToken: 'page-1' }), { status: 200 });
      }
      if (url.includes('/changes?')) {
        return new Response(
          JSON.stringify({
            newStartPageToken: 'page-2',
            changes: [
              {
                fileId: 'file-1',
                file: {
                  id: 'file-1',
                  name: 'Architecture Spec',
                  mimeType: 'application/vnd.google-apps.document',
                  parents: ['folder-123'],
                },
              },
              {
                fileId: 'file-trashed',
                file: {
                  id: 'file-trashed',
                  name: 'Old Doc',
                  mimeType: 'text/plain',
                  trashed: true,
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/files/file-1/export')) {
        return new Response('# Architecture Spec\n\nUses SQLite FTS5.', { status: 200 });
      }
      if (url.includes('/files/file-2/export')) {
        return new Response('tier,rpm\nteam,500', { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const gdrive = new GoogleDriveConnector({
      fetchFn: mockFetch,
      clientId: 'cid',
      clientSecret: 'csec',
    });

    const auth = {
      credentialId: 'cred-1',
      provider: 'google_drive' as const,
      accessToken: 'expired-token',
      refreshToken: 'refresh-123',
      expiresAt: Date.now() - 10_000,
    };
    const config = { folderId: 'folder-123' };

    const initial = await gdrive.fetchChanges(auth, config);
    expect(tokenRefreshed).toBe(true);
    expect(initial.addedOrModified).toHaveLength(2);
    expect(initial.nextCursor).toBe('page-1');

    const delta = await gdrive.fetchChanges(auth, config, 'page-1');
    expect(delta.addedOrModified).toHaveLength(1);
    expect(delta.deletedExternalIds).toEqual(['file-trashed']);
    expect(delta.nextCursor).toBe('page-2');

    const mdDoc = await gdrive.fetchContent(auth, config, initial.addedOrModified[0]);
    expect(mdDoc.content).toContain('# Architecture Spec');

    const csvSheet = await gdrive.fetchContent(auth, config, initial.addedOrModified[1]);
    expect(csvSheet.content).toContain('tier,rpm');

    expect(extractDocxXmlText('<w:p><w:t>Hello</w:t><w:t> DOCX</w:t></w:p>')).toBe('Hello DOCX');

    const registry = createDefaultConnectorRegistry({ googleDrive: gdrive });
    expect(() => registry.get('jira')).toThrowError(ConnectorError);
    try {
      registry.get('jira');
    } catch (err) {
      expect((err as ConnectorError).code).toBe('CONNECTOR_NOT_IMPLEMENTED');
    }
  });
});
