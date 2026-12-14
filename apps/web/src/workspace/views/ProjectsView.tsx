import { useState, type FormEvent } from 'react';
import type {
  PlatformApiClient,
  ProjectDto,
  SourceVisibility,
} from '../../api/platformClient.js';

export interface ProjectsViewProps {
  client: PlatformApiClient;
  orgId: string;
  projects: ProjectDto[];
  onRefresh: () => void;
}

export function ProjectsView({
  client,
  orgId,
  projects,
  onRefresh,
}: ProjectsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<SourceVisibility>('org');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await client.createProject(orgId, {
        name: name.trim(),
        description: description.trim() || undefined,
        visibility,
      });
      setName('');
      setDescription('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (projectId: string) => {
    setError(null);
    try {
      await client.deleteProject(orgId, projectId);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project.');
    }
  };

  return (
    <div className="ws-stack" data-testid="ws-projects-view">
      {error ? (
        <div className="ws-error-banner" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Create Engineering Project</h3>
        </div>
        <form className="ws-form-grid" onSubmit={(e) => void handleCreate(e)}>
          <div className="ws-field">
            <label htmlFor="ws-proj-name" className="ws-label">Project Name</label>
            <input
              id="ws-proj-name"
              className="ws-input"
              placeholder="e.g. Payments Platform"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="ws-field">
            <label htmlFor="ws-proj-vis" className="ws-label">Access Policy</label>
            <select
              id="ws-proj-vis"
              className="ws-select"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as SourceVisibility)}
            >
              <option value="org">org (All org members)</option>
              <option value="project_members">project_members</option>
              <option value="restricted">restricted (Admins only)</option>
            </select>
          </div>
          <div className="ws-field">
            <label htmlFor="ws-proj-desc" className="ws-label">Description</label>
            <input
              id="ws-proj-desc"
              className="ws-input"
              placeholder="Repos, ADRs, and APIs for this boundary"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="ws-form-actions">
            <button
              type="submit"
              className="landing-btn landing-btn--primary"
              disabled={submitting}
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </section>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Projects ({projects.length})</h3>
        </div>
        {projects.length === 0 ? (
          <p className="ws-muted" data-testid="ws-projects-empty">
            No projects found. Create a project to group repositories and Drive folders.
          </p>
        ) : (
          <div className="ws-list">
            {projects.map((p) => (
              <article key={p.id} className="ws-list-item">
                <div>
                  <strong>{p.name}</strong>
                  <div className="ws-muted">
                    <code>{p.slug}</code> · visibility: {p.visibility}
                    {p.description ? ` · ${p.description}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="landing-btn"
                  onClick={() => void handleDelete(p.id)}
                >
                  Delete
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
