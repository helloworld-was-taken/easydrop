import type { ClientSnapshot } from '../lib/client.ts';
import { LogView } from './LogView.tsx';
import { ProgressBar } from './ProgressBar.tsx';

interface SessionViewProps {
  snapshot: ClientSnapshot;
}

const PHASE_TEXT: Record<ClientSnapshot['phase'], string> = {
  idle: 'not connected',
  connecting: 'connecting to the server',
  waiting: 'waiting for the other side to join',
  linking: 'setting up the direct connection',
  ready: 'connected — the file can travel',
  sending: 'sending',
  receiving: 'receiving',
  done: 'done',
  error: 'something went wrong',
};

export function SessionView({ snapshot }: SessionViewProps) {
  return (
    <div className="session">
      <div className="session-head">
        <div>
          <p className="label">session code</p>
          <p className="code" data-testid="session-code">
            {snapshot.code ?? '——————'}
          </p>
        </div>
        <div className="session-status">
          <p className="label">status</p>
          <p className="status" data-testid="status">
            {PHASE_TEXT[snapshot.phase]}
          </p>
        </div>
        <div className="session-peers">
          <p className="label">peers ({snapshot.peers.length})</p>
          <p className="peers" data-testid="peer-list" data-count={snapshot.peers.length}>
            {snapshot.peers.length === 0
              ? 'nobody else here yet'
              : snapshot.peers.map((peerId) => peerId.slice(0, 8)).join(', ')}
          </p>
        </div>
      </div>

      {snapshot.progress ? <ProgressBar percent={snapshot.progress.percent} /> : null}

      {snapshot.sent ? (
        <p className="digest" data-testid="digest">
          sent digest <code data-testid="digest-value">{snapshot.sent.digest}</code>
        </p>
      ) : null}

      {snapshot.received ? (
        <p className="digest" data-testid="digest">
          received digest <code data-testid="digest-value">{snapshot.received.digest}</code>
        </p>
      ) : null}

      {snapshot.error ? <p className="error" data-testid="error">{snapshot.error}</p> : null}

      <LogView entries={snapshot.log} />
    </div>
  );
}
