/**
 * A reader that stops early (`| head`) closes the pipe, and the next write fails with EPIPE.
 * That is normal use: stop writing to that stream and let the command finish, so it still
 * closes its database and connection. Any other write error ends the process as before.
 * Returns whether the pipe has been closed; `onClose` runs once when it closes.
 */
export function watchForClosedPipe(stream: NodeJS.EventEmitter, onClose?: () => void): () => boolean {
  let closed = false;
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error;
    if (closed) return;
    closed = true;
    onClose?.();
  });
  return () => closed;
}
