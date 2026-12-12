import crypto from 'node:crypto';
import argon2 from 'argon2';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    timeCost: 2,
    memoryCost: 32_768,
    parallelism: 2
  });
}

export async function verifyPassword(password: string, storedHash?: string | null): Promise<boolean> {
  if (!storedHash) return false;
  try {
    return await argon2.verify(storedHash, password);
  } catch {
    return false;
  }
}

export function csrfToken(req: Request): string {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

export function requireCsrf(req: Request, supplied: unknown): void {
  const expected = req.session.csrfToken ?? '';
  if (typeof supplied !== 'string' || expected.length === 0 || supplied.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    throw new HttpError(403, 'Your security token is missing or expired. Refresh the page and try again.');
  }
}

export function requireRole(user: Express.User | undefined, role: 'teacher' | 'principal'): asserts user is Express.User {
  if (!user) throw new HttpError(401, 'Please sign in to continue.');
  if (user.role !== role) {
    throw new HttpError(403, 'Your account does not have permission to perform this action.');
  }
}

export function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function authMiddleware(prisma: PrismaClient): RequestHandler {
  return asyncRoute(async (req, _res, next) => {
    const userId = req.session.userId;
    if (!Number.isInteger(userId)) {
      throw new HttpError(401, 'Please sign in to continue.');
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { school: true }
    });
    if (!user) {
      req.session.destroy(() => undefined);
      throw new HttpError(401, 'Your session has expired. Please sign in again.');
    }
    req.user = user;
    next();
  });
}
