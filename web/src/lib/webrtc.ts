import type { IceCandidatePayload } from '@easydrop/shared';

/**
 * The part of an RTCDataChannel that EasyDrop actually uses. Keeping it
 * structural means the transfer engine can be tested with a fake channel
 * instead of a real browser.
 */
export interface DataChannelLike {
  binaryType: string;
  /** Bytes the browser has queued but not yet sent. */
  bufferedAmount: number;
  /** The browser fires `bufferedamountlow` when the buffer drops below this. */
  bufferedAmountLowThreshold: number;
  readyState: string;
  send(data: ArrayBuffer | ArrayBufferView | string): void;
  close(): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface PeerOptions {
  iceServers?: RTCIceServer[];
  /** Called for every ICE candidate the browser produces. */
  onIceCandidate?: (candidate: IceCandidatePayload) => void;
}

/**
 * One end of a WebRTC connection.
 *
 * The roles are fixed and asymmetric: the session creator offers, the joiner
 * answers. No glare handling, because there is never a glare.
 */
export class Peer {
  private channel: DataChannelLike | null = null;
  private pendingCandidates: IceCandidatePayload[] = [];
  private hasRemoteDescription = false;

  constructor(
    private readonly pc: RTCPeerConnection,
    private readonly onIceCandidate?: (candidate: IceCandidatePayload) => void,
  ) {
    this.pc.onicecandidate = (event) => {
      const candidate = event.candidate;
      if (!candidate) return;
      this.onIceCandidate?.(toIcePayload(candidate));
    };
  }

  /** The data channel, once it exists. */
  get dataChannel(): DataChannelLike | null {
    return this.channel;
  }

  /** The underlying peer connection. */
  get connection(): RTCPeerConnection {
    return this.pc;
  }

  /**
   * Offerer side: open the data channel and produce the offer.
   */
  async startOffer(): Promise<string> {
    this.channel = this.pc.createDataChannel('easydrop') as unknown as DataChannelLike;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return offer.sdp ?? '';
  }

  /**
   * Answerer side: take the offer and produce the answer.
   */
  async acceptOffer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp });
    this.hasRemoteDescription = true;
    await this.flushCandidates();

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return answer.sdp ?? '';
  }

  /** Offerer side: take the answer. */
  async acceptAnswer(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
    this.hasRemoteDescription = true;
    await this.flushCandidates();
  }

  /**
   * Add an ICE candidate. Candidates often arrive before the remote
   * description, and adding one too early throws. They are queued until the
   * remote description is set.
   */
  async addIceCandidate(candidate: IceCandidatePayload): Promise<void> {
    if (!this.hasRemoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    await this.pc.addIceCandidate(candidate);
  }

  /** Answerer side: the offerer opens the channel, we receive it. */
  onDataChannel(handler: (channel: DataChannelLike) => void): void {
    this.pc.ondatachannel = (event) => {
      this.channel = event.channel as unknown as DataChannelLike;
      handler(this.channel);
    };
  }

  /** Close everything. Used by the panic button and by error handling. */
  close(): void {
    this.channel?.close();
    this.pc.close();
    this.pendingCandidates = [];
  }

  /**
   * Which candidate pair the browser actually picked: `host`, `srflx` or
   * `relay`. It is the honest answer to "did this go over the local network,
   * through a STUN server, or through a TURN relay".
   */
  async selectedCandidatePair(): Promise<string | null> {
    if (typeof this.pc.getStats !== 'function') return null;

    const stats = await this.pc.getStats();
    let pairId: string | undefined;
    stats.forEach((report) => {
      const transport = report as { type?: string; selectedCandidatePairId?: string };
      if (transport.type === 'transport' && transport.selectedCandidatePairId) {
        pairId = transport.selectedCandidatePairId;
      }
    });
    if (!pairId) return null;

    const pair = stats.get(pairId) as
      | { localCandidateId?: string; remoteCandidateId?: string }
      | undefined;
    if (!pair) return null;

    const local = pair.localCandidateId
      ? (stats.get(pair.localCandidateId) as { candidateType?: string } | undefined)
      : undefined;
    const remote = pair.remoteCandidateId
      ? (stats.get(pair.remoteCandidateId) as { candidateType?: string } | undefined)
      : undefined;

    return `${local?.candidateType ?? 'unknown'} → ${remote?.candidateType ?? 'unknown'}`;
  }

  private async flushCandidates(): Promise<void> {
    const queued = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const candidate of queued) {
      await this.pc.addIceCandidate(candidate);
    }
  }
}

/** Build a peer connection and wrap it. */
export function createPeer(options: PeerOptions = {}): Peer {
  const pc = new RTCPeerConnection({ iceServers: options.iceServers ?? [] });
  return new Peer(pc, options.onIceCandidate);
}

function toIcePayload(candidate: RTCIceCandidate): IceCandidatePayload {
  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid,
    sdpMLineIndex: candidate.sdpMLineIndex,
    usernameFragment: candidate.usernameFragment,
  };
}
