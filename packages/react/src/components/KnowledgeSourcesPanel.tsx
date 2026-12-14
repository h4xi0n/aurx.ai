import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  AurxApiClient,
  MAX_UPLOAD_SIZE_BYTES,
  type IngestedDocument,
  type AurxConfig,
} from '@aurx/core';
import { useFocusTrap } from '../hooks/useFocusTrap.js';

export interface KnowledgeSourcesPanelProps {
  isOpen: boolean;
  config: AurxConfig;
  apiClient: AurxApiClient;
  onClose: () => void;
}

function getExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  return dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : '';
}

export function KnowledgeSourcesPanel({
  isOpen,
  config,
  apiClient,
  onClose,
}: KnowledgeSourcesPanelProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [documents, setDocuments] = useState<IngestedDocument[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useFocusTrap(modalRef, isOpen, onClose);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmDeleteId]);

  useEffect(() => {
    setUploadStatus(null);
    setUploadError(null);
    setConfirmDeleteId(null);
    if (!isOpen) return;
    let cancelled = false;
    apiClient
      .listDocuments()
      .then((res) => {
        if (!cancelled) setDocuments(res.documents);
      })
      .catch(() => {
        if (!cancelled) {
          setUploadError('Unable to load indexed documents.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, apiClient]);

  if (!isOpen) return null;

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError(null);
    const ext = getExtension(file.name);

    if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext as (typeof ALLOWED_UPLOAD_EXTENSIONS)[number])) {
      const msg = `Unsupported file extension "${ext || 'unknown'}". Allowed: ${ALLOWED_UPLOAD_EXTENSIONS.join(', ')}`;
      setUploadError(msg);
      setUploadStatus(null);
      config.onTelemetry?.({
        type: 'aurx_doc_ingested',
        file_ext: ext || 'unknown',
        file_size_bytes: file.size,
        chunk_count: 0,
        status: 'rejected',
      });
      return;
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      const msg = `File exceeds maximum allowed size of ${Math.round(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024))} MB.`;
      setUploadError(msg);
      setUploadStatus(null);
      config.onTelemetry?.({
        type: 'aurx_doc_ingested',
        file_ext: ext,
        file_size_bytes: file.size,
        chunk_count: 0,
        status: 'rejected',
      });
      return;
    }

    setIsUploading(true);
    setUploadStatus('Chunking & Embedding...');

    try {
      const result = await apiClient.uploadDocument(file);
      setDocuments((prev) => [result.document, ...prev]);
      setUploadStatus(`Indexed (${result.document.chunkCount} chunks)`);
      config.onTelemetry?.({
        type: 'aurx_doc_ingested',
        file_ext: result.document.ext,
        file_size_bytes: result.document.sizeBytes,
        chunk_count: result.document.chunkCount,
        status: 'indexed',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to upload document.';
      setUploadError(message);
      setUploadStatus(null);
      config.onTelemetry?.({
        type: 'aurx_doc_ingested',
        file_ext: ext,
        file_size_bytes: file.size,
        chunk_count: 0,
        status: 'rejected',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setUploadError(null);
    try {
      await apiClient.deleteDocument(id);
      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to delete document.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="aurx-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="aurx-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Knowledge Sources"
        data-testid="aurx-knowledge-sources-panel"
      >
        <div className="aurx-inspector-header">
          <strong>Knowledge Sources</strong>
          <button
            type="button"
            className="aurx-btn aurx-btn--ghost aurx-touch-target"
            onClick={onClose}
            aria-label="Close knowledge sources"
          >
            ✕
          </button>
        </div>

        <div className="aurx-modal-body">
          <div>
            <label
              htmlFor="aurx-doc-upload"
              style={{ display: 'block', fontWeight: 600, marginBottom: '6px' }}
            >
              Upload knowledge document
            </label>
            <p style={{ margin: '0 0 6px', fontSize: '0.75rem', color: 'var(--aurx-text-muted)' }}>
              Supported formats: .md, .txt, .json, .pdf
            </p>
            <input
              id="aurx-doc-upload"
              className="aurx-file-input"
              type="file"
              accept=".md,.txt,.json,.pdf"
              onChange={handleFileChange}
              disabled={isUploading}
            />
          </div>

          {uploadStatus ? (
            <div role="status" className="aurx-badge aurx-badge--public">
              {uploadStatus}
            </div>
          ) : null}

          {uploadError ? (
            <div role="alert" className="aurx-inline-error">
              <span>{uploadError}</span>
            </div>
          ) : null}

          {config.knowledgeSources.length > 0 ? (
            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.875rem' }}>
                Configured Sources
              </h3>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '8px' }}>
                {config.knowledgeSources.map((src) => {
                  const vis = src.visibility ?? 'public';
                  return (
                    <li
                      key={src.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        border: '1px solid var(--aurx-border-subtle)',
                        borderRadius: 'var(--aurx-radius-sm)',
                      }}
                    >
                      <span>{src.title}</span>
                      <span className={`aurx-badge aurx-badge--${vis}`}>
                        {vis}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {documents.length > 0 ? (
            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.875rem' }}>
                Indexed Documents
              </h3>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '8px' }}>
                {documents.map((doc) => {
                  const vis = doc.visibility ?? 'public';
                  return (
                    <li
                      key={doc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        border: '1px solid var(--aurx-border-subtle)',
                        borderRadius: 'var(--aurx-radius-sm)',
                      }}
                    >
                      <div>
                        <strong>{doc.filename}</strong>{' '}
                        <span className="aurx-badge">
                          Indexed ({doc.chunkCount} chunks)
                        </span>{' '}
                        <span className={`aurx-badge aurx-badge--${vis}`}>
                          {vis}
                        </span>
                      </div>
                      {confirmDeleteId === doc.id ? (
                        <div style={{ display: 'inline-flex', gap: '4px' }}>
                          <button
                            type="button"
                            className="aurx-btn aurx-btn--danger aurx-touch-target"
                            onClick={() => void handleDelete(doc.id)}
                            disabled={deletingId === doc.id}
                            aria-label={`Confirm delete ${doc.filename}`}
                          >
                            {deletingId === doc.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            className="aurx-btn aurx-btn--ghost aurx-touch-target"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={deletingId === doc.id}
                            aria-label="Cancel delete"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="aurx-btn aurx-btn--ghost aurx-touch-target"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          disabled={deletingId === doc.id}
                          aria-label={`Delete ${doc.filename}`}
                        >
                          Delete
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
