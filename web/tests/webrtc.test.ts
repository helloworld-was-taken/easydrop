import { describe, expect, it, vi } from 'vitest';
import type { IceCandidatePayload } from '@easydrop/shared';
import { Peer, type DataChannelLike } from '../src/lib/webrtc.ts';

class FakeDataChannel implements DataChannelLike {
  binaryType = 'arraybuffer';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  readyState = 'connecting';
  sent: unknown[] = [];

  send(data: unknown): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 'closed';
  }

  addEventListener(): void {}

  removeEventListener(): void {}
}

class FakePeerConnection {
  localDescription: { type?: string; sdp?: string } | null = null;
  remoteDescription: { type?: string; sdp?: string } | null = null;
  addedCandidates: unknown[] = [];
  channels: FakeDataChannel[] = [];
  onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
  ondatachannel: ((event: { channel: FakeDataChannel }) => void) | null = null;

  createDataChannel(): FakeDataChannel {
    const channel = new FakeDataChannel();
    this.channels.push(channel);
    return channel;
  }

  async createOffer() {
    return { type: 'offer', sdp: 'offer-sdp' };
  }

  async createAnswer() {
    return { type: 'answer', sdp: 'answer-sdp' };
  }

  async setLocalDescription(description: { type?: string; sdp?: string }): Promise<void> {
    this.localDescription = description;
  }

  async setRemoteDescription(description: { type?: string; sdp?: string }): Promise<void> {
    this.remoteDescription = description;
  }

  async addIceCandidate(candidate: unknown): Promise<void> {
    this.addedCandidates.push(candidate);
  }
}

const candidate: IceCandidatePayload = { candidate: 'candidate:1 1 udp 1 10.0.0.1 1 typ host' };

function fakePeer(): { peer: Peer; pc: FakePeerConnection } {
  const pc = new FakePeerConnection();
  return { peer: new Peer(pc as unknown as RTCPeerConnection), pc };
}

describe('peer setup', () => {
  it('creates an offer, a data channel and a local description', async () => {
    const { peer, pc } = fakePeer();

    const sdp = await peer.startOffer();

    expect(sdp).toBe('offer-sdp');
    expect(pc.localDescription).toEqual({ type: 'offer', sdp: 'offer-sdp' });
    expect(pc.channels).toHaveLength(1);
  });

  it('answers an offer with an answer', async () => {
    const { peer, pc } = fakePeer();

    const sdp = await peer.acceptOffer('remote-offer');

    expect(sdp).toBe('answer-sdp');
    expect(pc.remoteDescription).toEqual({ type: 'offer', sdp: 'remote-offer' });
    expect(pc.localDescription).toEqual({ type: 'answer', sdp: 'answer-sdp' });
  });

  it('applies the answer to the offerer', async () => {
    const { peer, pc } = fakePeer();

    await peer.acceptAnswer('remote-answer');

    expect(pc.remoteDescription).toEqual({ type: 'answer', sdp: 'remote-answer' });
  });

  it('queues ICE candidates that arrive before the remote description', async () => {
    const { peer, pc } = fakePeer();

    await peer.addIceCandidate(candidate);
    expect(pc.addedCandidates).toHaveLength(0);

    await peer.acceptOffer('remote-offer');

    expect(pc.addedCandidates).toEqual([candidate]);
  });

  it('queues ICE candidates that arrive before the answer', async () => {
    const { peer, pc } = fakePeer();

    await peer.startOffer();
    await peer.addIceCandidate(candidate);
    expect(pc.addedCandidates).toHaveLength(0);

    await peer.acceptAnswer('remote-answer');

    expect(pc.addedCandidates).toEqual([candidate]);
  });

  it('passes a candidate straight through once the remote description is set', async () => {
    const { peer, pc } = fakePeer();

    await peer.acceptOffer('remote-offer');
    await peer.addIceCandidate(candidate);

    expect(pc.addedCandidates).toEqual([candidate]);
  });

  it('hands the data channel to the answerer', async () => {
    const { peer, pc } = fakePeer();
    const handler = vi.fn();

    peer.onDataChannel(handler);
    const channel = new FakeDataChannel();
    pc.ondatachannel?.({ channel });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(peer.dataChannel).toBe(channel);
  });
});
