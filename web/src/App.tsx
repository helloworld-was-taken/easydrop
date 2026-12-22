import { useState } from 'react';
import { useTransferClient } from './lib/useTransferClient.ts';
import { ReceiveTab } from './components/ReceiveTab.tsx';
import { SendTab } from './components/SendTab.tsx';
import { ThreatSection } from './components/ThreatSection.tsx';

const STEPS = [
  { title: 'scan', text: 'the other side scans a code or types it in' },
  { title: 'link', text: 'the two browsers connect directly, no file in between' },
  { title: 'move', text: 'the file is chunked, sent and checked chunk by chunk' },
  { title: 'save', text: 'nothing touches the disk until you press Save' },
];

const FEATURES = [
  'Any file type, straight from the phone to the computer',
  '16 KB chunks with backpressure, so big files do not freeze the tab',
  'A progress bar and a live log of everything that happens',
  'A SHA-256 tree digest checked on both sides',
  'No login, no install, no cable, no leftover session',
];

export function App() {
  const { client, snapshot } = useTransferClient();
  const [tab, setTab] = useState<'send' | 'receive'>('send');

  return (
    <div className="app">
      <section className="section intro">
        <h1>EasyDrop</h1>
        <p className="lead">
          Move a file from your phone to a computer you do not trust. No login, no install, no
          cable, no leftovers.
        </p>
        <p className="promise">the server never sees your file</p>
      </section>

      <section className="section" id="how">
        <h2>How it works</h2>
        <ol className="steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="step-number">{index + 1}</span>
              <span className="step-title">{step.title}</span>
              <span className="step-text">{step.text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="section" id="portal">
        <h2>Send or receive</h2>
        <div className="tabs">
          <div className="tab-buttons" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'send'}
              className={tab === 'send' ? 'tab-button active' : 'tab-button'}
              data-testid="tab-send"
              onClick={() => setTab('send')}
            >
              Send
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'receive'}
              className={tab === 'receive' ? 'tab-button active' : 'tab-button'}
              data-testid="tab-receive"
              onClick={() => setTab('receive')}
            >
              Receive
            </button>
          </div>

          {tab === 'send' ? (
            <SendTab client={client} snapshot={snapshot} />
          ) : (
            <ReceiveTab client={client} snapshot={snapshot} />
          )}
        </div>
      </section>

      <ThreatSection />

      <section className="section" id="features">
        <h2>What it does today</h2>
        <ul className="features">
          {FEATURES.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <p className="hint">
          Phase 1 of 8. Encryption, QR pairing, phone support and the metadata scrubber come later.
        </p>
      </section>
    </div>
  );
}
