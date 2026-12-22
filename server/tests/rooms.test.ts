import { describe, expect, it } from 'vitest';
import { RoomRegistry, type RoomSocket } from '../src/rooms';

function fakeSocket(id: string) {
  const sent: { event: string; payload: unknown }[] = [];
  const socket: RoomSocket = {
    id,
    emit(event: string, payload: unknown) {
      sent.push({ event, payload });
    },
  };
  return { socket, sent };
}

describe('room registry', () => {
  it('grows a room when a socket joins', () => {
    const rooms = new RoomRegistry();
    const { socket } = fakeSocket('a');

    rooms.join('ABC', socket);

    expect(rooms.size('ABC')).toBe(1);
    expect(rooms.peers('ABC')).toEqual(['a']);
  });

  it('removes the room when the last socket leaves', () => {
    const rooms = new RoomRegistry();
    const { socket } = fakeSocket('a');

    rooms.join('ABC', socket);
    rooms.leave('ABC', socket);

    expect(rooms.size('ABC')).toBe(0);
    expect(rooms.codes()).not.toContain('ABC');
  });

  it('broadcasts to every socket in the room', () => {
    const rooms = new RoomRegistry();
    const one = fakeSocket('a');
    const two = fakeSocket('b');

    rooms.join('ABC', one.socket);
    rooms.join('ABC', two.socket);
    rooms.broadcast('ABC', 'room:message', { hello: true });

    expect(one.sent).toEqual([{ event: 'room:message', payload: { hello: true } }]);
    expect(two.sent).toEqual([{ event: 'room:message', payload: { hello: true } }]);
  });

  it('never reaches a socket in another room', () => {
    const rooms = new RoomRegistry();
    const inside = fakeSocket('a');
    const outside = fakeSocket('z');

    rooms.join('ABC', inside.socket);
    rooms.join('XYZ', outside.socket);
    rooms.broadcast('ABC', 'room:message', { hello: true });

    expect(outside.sent).toHaveLength(0);
  });

  it('can skip one socket when broadcasting', () => {
    const rooms = new RoomRegistry();
    const one = fakeSocket('a');
    const two = fakeSocket('b');

    rooms.join('ABC', one.socket);
    rooms.join('ABC', two.socket);
    rooms.broadcast('ABC', 'room:message', { hello: true }, 'a');

    expect(one.sent).toHaveLength(0);
    expect(two.sent).toHaveLength(1);
  });

  it('is a no-op when broadcasting to an unknown room', () => {
    const rooms = new RoomRegistry();
    expect(() => rooms.broadcast('NOPE', 'room:message', { hello: true })).not.toThrow();
  });

  it('ignores a socket joining twice', () => {
    const rooms = new RoomRegistry();
    const { socket } = fakeSocket('a');

    rooms.join('ABC', socket);
    rooms.join('ABC', socket);

    expect(rooms.size('ABC')).toBe(1);
  });
});
