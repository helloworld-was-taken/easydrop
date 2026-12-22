/**
 * The tiny part of a socket.io socket the room registry needs. Keeping it
 * minimal means the registry can be tested without a real server.
 */
export interface RoomSocket {
  id: string;
  emit(event: string, payload: unknown): void;
}

/**
 * Which rooms exist, right now, in this process. Nothing here is stored on
 * disk: sessions last minutes and a restart is a reconnect, not data loss.
 */
export class RoomRegistry {
  private readonly rooms = new Map<string, Set<RoomSocket>>();

  /** Add a socket to a room. Joining twice does nothing. */
  join(code: string, socket: RoomSocket): void {
    let room = this.rooms.get(code);
    if (!room) {
      room = new Set<RoomSocket>();
      this.rooms.set(code, room);
    }
    room.add(socket);
  }

  /** Remove a socket. The room disappears when it becomes empty. */
  leave(code: string, socket: RoomSocket): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.delete(socket);
    if (room.size === 0) {
      this.rooms.delete(code);
    }
  }

  /** Send an event to every socket in the room, optionally skipping one. */
  broadcast(code: string, event: string, payload: unknown, exceptSocketId?: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const socket of room) {
      if (socket.id === exceptSocketId) continue;
      socket.emit(event, payload);
    }
  }

  /** How many sockets are in a room. */
  size(code: string): number {
    return this.rooms.get(code)?.size ?? 0;
  }

  /** The socket ids in a room. */
  peers(code: string): string[] {
    return [...(this.rooms.get(code) ?? [])].map((socket) => socket.id);
  }

  /** Every room code that currently has sockets. */
  codes(): string[] {
    return [...this.rooms.keys()];
  }

  /** Drop a whole room, for example when a session expires. */
  close(code: string): void {
    this.rooms.delete(code);
  }
}
