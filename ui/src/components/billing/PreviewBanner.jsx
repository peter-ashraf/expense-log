import React from 'react';
import { ShieldAlert, Lock } from 'lucide-react';
import { isPreviewIsolatedEnv } from '../../lib/bridge';

export default function PreviewBanner({ state, isViewer = false, compact = false }) {
  const preview = isPreviewIsolatedEnv();
  const readOnlySchema = Boolean(state?.readOnlySchema && !isViewer);

  if (!preview && !readOnlySchema) return null;

  return (
    <>
      {preview && (
        <div
          className="bl-preview-bar"
          role="status"
          data-testid="preview-isolation-banner"
          style={compact ? { borderRadius: 12, border: '1px solid color-mix(in srgb, var(--bl-warn) 30%, transparent)' } : undefined}
        >
          <ShieldAlert size={12} className="shrink-0" />
          <span>Preview mode — Demo / Isolated data only</span>
        </div>
      )}
      {readOnlySchema && (
        <div className="bl-ro-bar" role="status" data-testid="readonly-schema-banner">
          <Lock size={12} className="shrink-0" />
          <span>
            {state.rolledBackToV1
              ? `Read-only: rolled back to v${state.schemaVersion} while sheet is v${state.remoteSchemaVersion}.`
              : `Read-only: update this app to edit schema v${Math.max(state.schemaVersion || 1, state.remoteSchemaVersion || 1)} data.`}
          </span>
        </div>
      )}
    </>
  );
}
