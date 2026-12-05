// Call from a user gesture. The owner closes the capture when the turn ends.
export async function openMicrophone(devices: Pick<MediaDevices, 'getUserMedia'> = navigator.mediaDevices) {
  if (!devices?.getUserMedia) throw new Error('Microphone access requires HTTPS or localhost.');
  const stream = await devices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: false,
  });
  return {
    stream,
    close() { for (const track of stream.getTracks()) track.stop(); },
  };
}
