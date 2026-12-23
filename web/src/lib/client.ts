import type { SignalPayload } from '@easydrop/shared';
import { SignalClient } from './signal.ts';
import { createPeer, type DataChannelLike, type Peer } from './webrtc.ts';
import { receiveTransfer, sendFile, type TransferProgress } from './transfer.ts';

export type Phase =
  | 'idle'
  | 'connecting'
  | 'waiting'
  | 'linking'
  | 'ready'
  | 'sending'
  | 'receiving'
  | 'done'
  | 'error';

export type LogLevel = 'info' | 'ok' | 'warn' | 'error';

export interface LogEntry {
  at: number;
  level: LogLevel;
  text: string;
}

export interface ReceivedFile {
  name: string;
  size: number;
  digest: string;
  ok: boolean;
  blob: Blob;
}

export interface ClientSnapshot {
  phase: Phase;
  /** The session code, once there is one. */
  code: string | null;
  /** True when this tab created the session and therefore makes the offer. */
  isCreator: boolean;
  /** The ids of the other peers in the session. */
  peers: string[];
  error: string | null;
  log: LogEntry[];
  progress: TransferProgress | null;
  sent: { name: string; size: number; digest: string } | null;
  received: ReceivedFile | null;
}

const MAX_LOG_LINES = 200;

/**
 * The whole Phase 1 flow in one place: introduce two browsers, set up the
 * data channel, move the file, check the digest. The UI only reads the
 * snapshot and calls the methods.
 */
export class TransferClient {
  private readonly signal = new SignalClient();
  private readonly listeners = new Set<(snapshot: ClientSnapshot) => void>();

  private peer: Peer | null = null;
  private channel: DataChannelLike | null = null;
  private receiveController: AbortController | null = null;

  private snapshot: ClientSnapshot = {
    phase: 'idle',
    code: null,
    isCreator: false,
    peers: [],
    error: null,
    log: [],
    progress: null,
    sent: null,
    received: null,
  };

  subscribe(listener: (snapshot: ClientSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  get state(): ClientSnapshot {
    return this.snapshot;
  }

  /** Connect to the signaling server. */
  async connect(): Promise<void> {
    this.update({ phase: 'connecting' });
    try {
      await this.signal.connect();
      this.signal.onPeerJoined((peerId) => void this.onPeerJoined(peerId));
      this.signal.onPeerLeft((peerId) => {
        this.log('warn', `the other side left (${peerId})`);
        this.removePeer(peerId);
        this.abortReceive(new Error('the other side left before the file arrived'));
      });
      this.signal.onPeerList((peers) => this.update({ peers }));
      this.signal.onSignal((from, payload) => void this.onSignal(from, payload));
      this.update({ phase: 'idle' });
      this.log('info', 'connected to the signaling server');
    } catch (error) {
      this.fail('cannot reach the signaling server');
      throw error;
    }
  }

  /** Create a session and wait for the other side to join. */
  async createSession(): Promise<void> {
    const result = await this.signal.createSession();
    if (!result.ok || !result.code) {
      this.fail(result.message ?? 'the server refused to create a session');
      return;
    }
    this.update({ code: result.code, isCreator: true, phase: 'waiting' });
    this.log('ok', `session ${result.code} created — waiting for the other side`);
    this.signal.requestPeerList();
  }

  /** Join a session with the code the other side is showing. */
  async joinSession(code: string): Promise<void> {
    const result = await this.signal.joinSession(code.trim().toUpperCase());
    if (!result.ok) {
      this.fail(result.message ?? 'no session with that code');
      return;
    }
    this.update({ code: result.code ?? code, isCreator: false, phase: 'linking' });
    this.log('ok', `joined session ${result.code ?? code}`);
    // The joiner never hears `peer:joined` for the side that was already
    // waiting, so ask the server who is in the room.
    this.signal.requestPeerList();
  }

  /** Send a file. Only the creator sends in Phase 1. */
  async send(file: File): Promise<void> {
    if (!this.channel || this.channel.readyState !== 'open') {
      this.fail('the connection is not open yet');
      return;
    }

    this.update({ phase: 'sending', progress: null, error: null });
    this.log('info', `sending ${file.name} (${file.size} bytes)`);

    let lastLoggedPercent = -1;
    try {
      const result = await sendFile(this.channel, file, {
        name: file.name,
        mime: file.type,
        onProgress: (progress) => {
          this.update({ progress });
          // Log the send buffer now and then, so it is visible that the
          // backpressure keeps the buffer bounded.
          if (progress.percent >= lastLoggedPercent + 25) {
            lastLoggedPercent = progress.percent;
            this.log('info', `sent ${progress.percent}% (buffer ${this.channel?.bufferedAmount ?? 0} bytes)`);
          }
        },
      });
      this.update({
        phase: 'done',
        sent: { name: file.name, size: file.size, digest: result.digest },
      });
      this.log('ok', `sent — digest ${result.digest}`);
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'the transfer failed');
    }
  }

  /** Close everything. */
  disconnect(): void {
    this.peer?.close();
    this.peer = null;
    this.channel = null;
    this.signal.disconnect();
    this.update({ phase: 'idle', code: null, progress: null });
  }

  private async onPeerJoined(peerId: string): Promise<void> {
    this.update({ phase: 'linking' });
    this.addPeer(peerId);
    this.log('info', `the other side joined (${peerId}) — making the connection`);

    try {
      const peer = createPeer({
        onIceCandidate: (candidate) =>
          this.signal.sendSignal(peerId, { kind: 'ice', candidate }),
      });
      this.peer = peer;

      const offer = await peer.startOffer();
      this.signal.sendSignal(peerId, { kind: 'offer', sdp: offer });
      this.log('info', 'offer sent');

      // The offerer opens the channel itself, so it has to pick it up here.
      const channel = peer.dataChannel;
      if (channel) {
        this.onChannel(channel);
      }
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'the connection failed');
    }
  }

  private async onSignal(from: string, payload: SignalPayload): Promise<void> {
    try {
      if (payload.kind === 'offer') {
        if (!this.peer) {
          const peer = createPeer({
            onIceCandidate: (candidate) => this.signal.sendSignal(from, { kind: 'ice', candidate }),
          });
          this.peer = peer;
          peer.onDataChannel((channel) => this.onChannel(channel));
        }
        const answer = await this.peer.acceptOffer(payload.sdp);
        this.signal.sendSignal(from, { kind: 'answer', sdp: answer });
        this.log('info', 'answer sent');
        return;
      }

      if (payload.kind === 'answer') {
        await this.peer?.acceptAnswer(payload.sdp);
        this.log('info', 'answer received');
        return;
      }

      if (payload.kind === 'ice' && this.peer) {
        await this.peer.addIceCandidate(payload.candidate);
      }
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'the connection failed');
    }
  }

  private onChannel(channel: DataChannelLike): void {
    this.channel = channel;
    channel.binaryType = 'arraybuffer';

    let opened = false;
    const markOpen = () => {
      if (opened) return;
      opened = true;
      this.update({ phase: 'ready' });
      this.log('ok', 'the data channel is open');
      void this.reportCandidatePair();
    };

    channel.addEventListener('open', markOpen);
    channel.addEventListener('close', () => {
      this.log('warn', 'the data channel closed');
      this.abortReceive(new Error('the data channel closed before the file arrived'));
    });

    // The channel can already be open by the time we get here.
    if (channel.readyState === 'open') {
      markOpen();
    }

    // The joiner waits for the file. The listener is attached now, before the
    // channel is even open, so no message can slip through.
    if (!this.snapshot.isCreator) {
      void this.startReceiving(channel);
    }
  }

  private async startReceiving(channel: DataChannelLike): Promise<void> {
    this.update({ phase: 'receiving', progress: null });
    this.receiveController = new AbortController();
    try {
      const result = await receiveTransfer(channel, {
        onProgress: (progress) => this.update({ progress }),
        signal: this.receiveController.signal,
      });

      const received: ReceivedFile = {
        name: result.manifest.name,
        size: result.blob.size,
        digest: result.digest,
        ok: result.complete,
        blob: result.blob,
      };
      this.update({ phase: 'done', received });

      if (result.complete) {
        this.log('ok', `received ${received.name} — digest matches`);
      } else {
        const missing = result.missingChunks.join(', ');
        this.log('error', `received ${received.name} but it is not intact (missing chunk ${missing})`);
      }
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'the transfer failed');
    }
  }

  private abortReceive(reason: Error): void {
    this.receiveController?.abort(reason);
    this.receiveController = null;
  }

  private addPeer(peerId: string): void {
    if (this.snapshot.peers.includes(peerId)) return;
    this.update({ peers: [...this.snapshot.peers, peerId] });
  }

  private removePeer(peerId: string): void {
    if (!this.snapshot.peers.includes(peerId)) return;
    this.update({ peers: this.snapshot.peers.filter((peer) => peer !== peerId) });
  }

  private async reportCandidatePair(): Promise<void> {
    if (!this.peer) return;
    try {
      // The browser needs a moment before it reports the chosen pair.
      await new Promise((resolve) => setTimeout(resolve, 300));
      const pair = await this.peer.selectedCandidatePair();
      if (pair) {
        this.log('info', `candidate pair: ${pair}`);
      }
    } catch {
      // A missing stats readout is not worth bothering the user about.
    }
  }

  private fail(message: string): void {
    this.update({ phase: 'error', error: message });
    this.log('error', message);
  }

  private log(level: LogLevel, text: string): void {
    const entry: LogEntry = { at: Date.now(), level, text };
    const log = [...this.snapshot.log, entry].slice(-MAX_LOG_LINES);
    this.update({ log });
  }

  private update(patch: Partial<ClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
