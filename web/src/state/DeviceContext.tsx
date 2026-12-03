import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { DeviceInfo } from '@ledger/core';
import { getDevice, onDeviceChange } from '../data/device';

interface DeviceState {
  /** Null only while the app is starting. */
  device: DeviceInfo | null;
  /** False on viewer devices: screens hide add, edit and delete. */
  canEdit: boolean;
}

const DeviceContext = createContext<DeviceState>({ device: null, canEdit: false });

export function DeviceProvider({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState<DeviceInfo | null>(null);

  useEffect(() => {
    let active = true;
    void getDevice().then((d) => active && setDevice(d));
    const stop = onDeviceChange((d) => setDevice(d));
    return () => {
      active = false;
      stop();
    };
  }, []);

  // Until the device is loaded, offer nothing that changes records.
  return (
    <DeviceContext.Provider value={{ device, canEdit: device?.role === 'recorder' }}>{children}</DeviceContext.Provider>
  );
}

export const useDevice = () => useContext(DeviceContext);
