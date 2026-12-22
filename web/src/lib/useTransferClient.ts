import { useEffect, useState } from 'react';
import { TransferClient, type ClientSnapshot } from './client.ts';

/**
 * One client for the whole app, shared by the Send and the Receive tab.
 */
export function useTransferClient(): { client: TransferClient; snapshot: ClientSnapshot } {
  const [client] = useState(() => new TransferClient());
  const [snapshot, setSnapshot] = useState<ClientSnapshot>(client.state);

  useEffect(() => client.subscribe(setSnapshot), [client]);

  useEffect(() => {
    void client.connect();
    return () => client.disconnect();
  }, [client]);

  return { client, snapshot };
}
