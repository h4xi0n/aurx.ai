import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AurxApiClient,
  AurxApiError,
  MemoryKeyValueBackend,
  PendingQueue,
  SessionStore,
} from '@aurx/core';
import { AurxChat } from './AurxChat.js';
import { KnowledgeSourcesPanel } from './KnowledgeSourcesPanel.js';

describe('#14 KnowledgeSourcesPanel & OfflineQueueBanner', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('shows "Chunking & Embedding..." -> "Indexed (N chunks)" on upload and inline error on rejection', async () => {
    const client = new AurxApiClient({ fetchImpl: vi.fn() });
    vi.spyOn(client, 'listDocuments').mockResolvedValue({ documents: [] });

    let resolveUpload!: (val: { document: any }) => void;
    vi.spyOn(client, 'uploadDocument').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        })
    );

    render(
      <KnowledgeSourcesPanel
        isOpen={true}
        config={{
          agentName: 'Aurx',
          modelProvider: 'mock',
          theme: 'light',
          knowledgeSources: [],
        }}
        apiClient={client}
        onClose={vi.fn()}
      />
    );

    const fileInput = screen.getByLabelText('Upload knowledge document');
    const validFile = new File(['# Hello\nWorld'], 'notes.md', { type: 'text/markdown' });

    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(screen.getByRole('status')).toHaveTextContent('Chunking & Embedding...');

    await act(async () => {
      resolveUpload({
        document: {
          id: 'doc-1',
          filename: 'notes.md',
          ext: '.md',
          sizeBytes: 13,
          chunkCount: 3,
          status: 'indexed',
          visibility: 'public',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Indexed (3 chunks)');
    });

    // Reject unsupported extension
    const badFile = new File(['binary'], 'malware.exe', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Unsupported file extension');

    // Reject server-side EMPTY_PDF_TEXT
    vi.spyOn(client, 'uploadDocument').mockRejectedValueOnce(
      new AurxApiError(400, 'EMPTY_PDF_TEXT', 'Scanned PDF has no extractable text.')
    );
    const pdfFile = new File(['%PDF-1.4'], 'scan.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Scanned PDF has no extractable text.');
    });
  });

  it('queues prompt when offline and replays on reconnect via Retry', async () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    const client = new AurxApiClient({ fetchImpl: vi.fn() });
    const streamSpy = vi
      .spyOn(client, 'streamChat')
      .mockImplementation(async (_req, opts) => {
        opts.onEvent({ event: 'token', data: { delta: 'Replayed response' } });
        opts.onEvent({ event: 'done', data: { finishReason: 'stop' } });
      });

    render(
      <AurxChat
        config={{
          agentName: 'Aurx Offline Test',
          modelProvider: 'mock',
          theme: 'light',
          knowledgeSources: [],
        }}
        apiClient={client}
        sessionStore={new SessionStore(new MemoryKeyValueBackend())}
        pendingQueue={new PendingQueue(new MemoryKeyValueBackend())}
      />
    );

    const input = screen.getByLabelText('Message input');
    fireEvent.change(input, { target: { value: 'Queued question' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Offline — 1 queued prompt saved locally.');
    });
    expect(streamSpy).not.toHaveBeenCalled();

    // Simulate reconnect
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    const retryBtn = screen.getByRole('button', { name: 'Retry queued prompts' });
    await act(async () => {
      fireEvent.click(retryBtn);
    });

    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Replayed response')).toBeInTheDocument();
    });
  });
});
