import { useEffect, useState } from 'react';
import type { TransferClient, ClientSnapshot } from '../lib/client.ts';
import { SessionView } from './SessionView.tsx';

interface ReceiveTabProps {
  client: TransferClient;
  snapshot: ClientSnapshot;
}

export function ReceiveTab({ client, snapshot }: ReceiveTabProps) {
  const [code, setCode] = useState('');
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const received = snapshot.received;
    if (!received) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(received.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [snapshot.received]);

  return (
    <div className="tab-body">
      <div className="row">
        <input
          data-testid="join-code"
          type="text"
          placeholder="ABC123"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
        />
        <button
          type="button"
          data-testid="join-session"
          disabled={code.length !== 6}
          onClick={() => void client.joinSession(code)}
        >
          Join
        </button>
      </div>

      {snapshot.code ? <SessionView snapshot={snapshot} /> : null}

      {snapshot.received ? (
        <div className="received" data-testid="received">
          <p>
            <strong>{snapshot.received.name}</strong> — {snapshot.received.size} bytes
          </p>
          {snapshot.received.ok ? (
            <p className="ok" data-testid="digest-ok">
              digest matches, the file is intact
            </p>
          ) : (
            <p className="error" data-testid="digest-bad">
              digest does not match, the file is damaged
            </p>
          )}
          {url ? (
            <a data-testid="save-file" href={url} download={snapshot.received.name}>
              Save the file
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
