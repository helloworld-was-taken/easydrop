import type { LogEntry } from '../lib/client.ts';

interface LogViewProps {
  entries: LogEntry[];
}

function timeOf(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(
    date.getSeconds(),
  ).padStart(2, '0')}`;
}

export function LogView({ entries }: LogViewProps) {
  return (
    <div className="log" data-testid="log">
      {entries.length === 0 ? <p className="log-empty">nothing happened yet</p> : null}
      {entries.map((entry, index) => (
        <div key={`${entry.at}-${index}`} className={`log-line log-${entry.level}`}>
          <span className="log-time">{timeOf(entry.at)}</span>
          <span className="log-text">{entry.text}</span>
        </div>
      ))}
    </div>
  );
}
