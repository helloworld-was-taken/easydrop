const PROTECTED = [
  'No login, no account, no session cookie on the computer you do not own',
  'Nothing is written to disk until you press Save',
  'The server introduces the two browsers and never sees the file',
  'No USB cable, so the phone is never exposed to the lab PC',
  'Every byte is checked with a SHA-256 tree digest on both sides',
];

const NOT_PROTECTED = [
  'A keylogger or a screen recorder on that computer',
  'The person receiving the file taking a photo of the screen',
  'A phone that is already compromised',
  'A malicious browser extension on either device',
  'Your IP address — the server and any TURN relay see it',
];

export function ThreatSection() {
  return (
    <section className="section" id="threats">
      <h2>What it protects, and what it cannot</h2>
      <div className="columns">
        <div className="column column-good">
          <h3>Protects you from</h3>
          <ul>
            {PROTECTED.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="column column-warn">
          <h3>Cannot protect you from</h3>
          <ul>
            {NOT_PROTECTED.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
