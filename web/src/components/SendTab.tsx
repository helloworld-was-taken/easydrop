import { useState } from 'react';
import type { TransferClient, ClientSnapshot } from '../lib/client.ts';
import { SessionView } from './SessionView.tsx';

interface SendTabProps {
  client: TransferClient;
  snapshot: ClientSnapshot;
}

export function SendTab({ client, snapshot }: SendTabProps) {
  const [file, setFile] = useState<File | null>(null);

  const canSend = snapshot.phase === 'ready' && file !== null;

  return (
    <div className="tab-body">
      <div className="row">
        <input
          data-testid="file-input"
          type="file"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          data-testid="create-session"
          disabled={snapshot.phase === 'connecting'}
          onClick={() => void client.createSession()}
        >
          Create session
        </button>
      </div>

      {file ? (
        <p className="hint">
          ready to send <strong>{file.name}</strong> ({file.size} bytes)
        </p>
      ) : (
        <p className="hint">pick a file first</p>
      )}

      {snapshot.code ? (
        <>
          <p className="hint">
            give this code to the other side, then press send when the status says connected.
          </p>
          <button
            type="button"
            className="primary"
            data-testid="send-file"
            disabled={!canSend}
            onClick={() => file && void client.send(file)}
          >
            Send file
          </button>
          <SessionView snapshot={snapshot} />
        </>
      ) : null}
    </div>
  );
}
