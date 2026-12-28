import type { IncomingMessage, ServerResponse } from 'node:http';
declare function blog(req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void): void;
export = blog;
