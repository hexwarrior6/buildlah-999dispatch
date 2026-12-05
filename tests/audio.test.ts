import { expect, it, vi } from 'vitest';
import { openMicrophone } from '../src/audio/microphone';

it('releases every input track after the microphone check', async () => {
  const stop = vi.fn();
  const devices = { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }, { stop }] }) };
  const mic = await openMicrophone(devices);
  expect(devices.getUserMedia).toHaveBeenCalledOnce();
  mic.close();
  expect(stop).toHaveBeenCalledTimes(2);
});
