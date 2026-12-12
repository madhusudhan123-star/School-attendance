import 'express-session';
import type { Prisma } from '@prisma/client';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
    flash?: string;
  }
}

declare global {
  namespace Express {
    interface User extends Prisma.UserGetPayload<{ include: { school: true } }> {}
    interface Request {
      user?: User;
    }
  }
}

export {};
