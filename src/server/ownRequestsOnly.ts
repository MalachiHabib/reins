import { isIP } from 'node:net';

import type { RequestHandler } from 'express';

const READS = new Set(['GET', 'HEAD']);

function hostnameOf(host: string): string {
  try {
    return new URL(`http://${host}`).hostname.replaceAll(/^\[|\]$/g, '');
  } catch {
    return '';
  }
}

const canBeRebound = (hostname: string): boolean =>
  hostname !== 'localhost' && isIP(hostname) === 0;

export function ownRequestsOnly(boundHost: string): RequestHandler {
  return (req, res, next) => {
    const { host = '', origin } = req.headers;
    const hostname = hostnameOf(host);
    if (canBeRebound(hostname) && hostname !== boundHost.toLowerCase()) {
      res.status(403).json({ error: 'reins only answers requests addressed to this computer' });
      return;
    }
    if (!READS.has(req.method) && origin !== undefined && origin !== `http://${host}`) {
      res.status(403).json({ error: 'reins only takes changes from its own page' });
      return;
    }
    next();
  };
}
