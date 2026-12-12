import path from 'node:path';
import fs from 'node:fs';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { Pool } from 'pg';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import argon2 from 'argon2';
import type { PrismaClient } from '@prisma/client';
import { loadConfig } from './config';
import { asyncRoute, authMiddleware, csrfToken, HttpError, requireCsrf, requireRole, verifyPassword } from './security';
import {
  createCorrectionRequest,
  decideCorrection,
  getPrincipalCorrection,
  getPrincipalDashboard,
  getTeacherCorrectionForm,
  getTeacherDashboard,
  STATUSES
} from './workflow';

const dummyPasswordHash = argon2.hash('not-a-real-user-password', {
  type: argon2.argon2id, timeCost: 2, memoryCost: 32_768, parallelism: 2
});

interface AppOptions {
  testMode?: boolean;
}

function objectBody(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function positiveInteger(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function safeUser(user: Express.User) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

export function createApp(prisma: PrismaClient, options: AppOptions = {}) {
  const config = loadConfig();
  const app = express();
  const testMode = options.testMode ?? config.environment === 'test';

  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"]
      }
    }
  }));
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  let sessionPool: Pool | undefined;
  let store: session.Store | undefined;
  if (!testMode) {
    sessionPool = new Pool({ connectionString: config.databaseUrl, max: 5 });
    const PgStore = connectPgSimple(session);
    store = new PgStore({
      pool: sessionPool,
      tableName: 'app_sessions',
      createTableIfMissing: true,
      pruneSessionInterval: 60 * 15
    });
  }
  app.locals.sessionPool = sessionPool;
  app.use(session({
    name: 'register_session',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    ...(store ? { store } : {}),
    cookie: {
      httpOnly: true,
      secure: config.environment === 'production',
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000
    }
  }));

  const requireAuth = authMiddleware(prisma);

  app.get('/api/auth/csrf', (req, res) => {
    res.json({ csrfToken: csrfToken(req) });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const user = req.user!;
    res.json({ user: safeUser(user), school: { id: user.school.id, name: user.school.name, code: user.school.code } });
  });

  app.post('/api/auth/login', asyncRoute(async (req, res) => {
    const body = objectBody(req.body);
    requireCsrf(req, body.csrfToken);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const account = email.length <= 254 ? await prisma.user.findUnique({ where: { email }, include: { school: true } }) : null;
    const storedHash = account?.passwordHash ?? await dummyPasswordHash;
    const valid = password.length <= 1024 && await verifyPassword(password, storedHash);
    if (!valid || !account) throw new HttpError(401, 'Email or password is incorrect.');

    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((error) => error ? reject(error) : resolve());
    });
    req.session.userId = account.id;
    csrfToken(req);
    res.json({
      user: safeUser(account),
      school: { id: account.school.id, name: account.school.name, code: account.school.code }
    });
  }));

  app.post('/api/auth/logout', asyncRoute(async (req, res) => {
    const body = objectBody(req.body);
    requireCsrf(req, body.csrfToken);
    await new Promise<void>((resolve, reject) => {
      req.session.destroy((error) => error ? reject(error) : resolve());
    });
    res.clearCookie('register_session', { httpOnly: true, sameSite: 'lax', secure: config.environment === 'production' });
    res.json({ message: 'Signed out.' });
  }));

  app.get('/api/teacher/dashboard', requireAuth, asyncRoute(async (req, res) => {
    const classroomRaw = req.query.classroom;
    const classroomId = classroomRaw === undefined || classroomRaw === '' ? undefined : positiveInteger(classroomRaw);
    if (classroomRaw !== undefined && classroomRaw !== '' && classroomId === undefined) {
      throw new HttpError(422, 'Choose a valid class filter.');
    }
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (status && !STATUSES.includes(status as (typeof STATUSES)[number])) {
      throw new HttpError(422, 'Choose a valid attendance filter.');
    }
    res.json(await getTeacherDashboard(prisma, req.user!, classroomId, status));
  }));

  app.get('/api/teacher/attendance/:attendanceId/correction', requireAuth, asyncRoute(async (req, res) => {
    const attendanceId = positiveInteger(req.params.attendanceId);
    if (!attendanceId) throw new HttpError(404, 'Attendance entry not found or not available to your account.');
    res.json(await getTeacherCorrectionForm(prisma, req.user!, attendanceId));
  }));

  app.post('/api/teacher/attendance/:attendanceId/corrections', requireAuth, asyncRoute(async (req, res) => {
    const body = objectBody(req.body);
    requireRole(req.user, 'teacher');
    requireCsrf(req, body.csrfToken);
    const attendanceId = positiveInteger(req.params.attendanceId);
    const expectedVersion = positiveInteger(body.version);
    if (!attendanceId) throw new HttpError(404, 'Attendance entry not found or not available to your account.');
    if (!expectedVersion) throw new HttpError(422, 'A valid attendance version is required.');
    if (typeof body.proposed !== 'string' || typeof body.reason !== 'string') {
      throw new HttpError(422, 'A proposed status and reason are required.');
    }
    const id = await createCorrectionRequest(prisma, req.user!, attendanceId, body.proposed, body.reason, expectedVersion);
    res.status(201).json({ id, message: 'Correction requested. Attendance stays unchanged until the principal approves it.' });
  }));

  app.get('/api/principal/dashboard', requireAuth, asyncRoute(async (req, res) => {
    res.json(await getPrincipalDashboard(prisma, req.user!));
  }));

  app.get('/api/principal/requests/:correctionId', requireAuth, asyncRoute(async (req, res) => {
    const correctionId = positiveInteger(req.params.correctionId);
    if (!correctionId) throw new HttpError(404, 'Correction request not found or not available to your school.');
    res.json(await getPrincipalCorrection(prisma, req.user!, correctionId));
  }));

  app.post('/api/principal/requests/:correctionId/decision', requireAuth, asyncRoute(async (req, res) => {
    const body = objectBody(req.body);
    requireRole(req.user, 'principal');
    requireCsrf(req, body.csrfToken);
    const correctionId = positiveInteger(req.params.correctionId);
    if (!correctionId) throw new HttpError(404, 'Correction request not found or not available to your school.');
    if (typeof body.outcome !== 'string') throw new HttpError(422, 'Choose approve or reject.');
    const outcome = await decideCorrection(prisma, req.user!, correctionId, body.outcome);
    res.json({ outcome, message: outcome === 'approved'
      ? 'Request approved. The attendance register has been updated.'
      : 'Request rejected. The attendance register was not changed.' });
  }));

  app.get('/health', asyncRoute(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  }));

  const clientDist = path.resolve(__dirname, '../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: config.environment === 'production' ? '1h' : 0 }));
    app.get(/^(?!\/api\/|\/health$).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    const candidate = error as { status?: number; type?: string; message?: string };
    if (candidate?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Request body must be valid JSON.' });
      return;
    }
    // Avoid exposing SQL, secrets or internal implementation details to clients.
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}
