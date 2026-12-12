import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../src/app';
import { DEMO_PASSWORD, seed } from '../src/seed';

process.env.APP_ENV = 'test';
process.env.SESSION_SECRET = 'test-secret-with-at-least-thirty-two-characters';

const prisma = new PrismaClient();
const app = createApp(prisma, { testMode: true });

type Agent = ReturnType<typeof request.agent>;

async function resetDatabase() {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE decisions, correction_requests, attendance, students, teacher_assignments, classrooms, users, schools RESTART IDENTITY CASCADE');
  await seed(prisma);
}

async function csrf(agent: Agent): Promise<string> {
  const result = await agent.get('/api/auth/csrf').expect(200);
  return result.body.csrfToken as string;
}

async function login(agent: Agent, email = 'teacher@willow.example') {
  const token = await csrf(agent);
  return agent.post('/api/auth/login').send({ email, password: DEMO_PASSWORD, csrfToken: token }).expect(200);
}

beforeAll(async () => {
  await prisma.$connect();
  await resetDatabase();
});

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('school attendance correction workflow', () => {
  test('teacher reads are restricted to assigned class and own school', async () => {
    const agent = request.agent(app);
    await login(agent);
    const dashboard = await agent.get('/api/teacher/dashboard').expect(200);
    const names = dashboard.body.rows.map((row: any) => row.student.name);
    expect(names).toContain('Amelia Brooks');
    expect(names).not.toContain('Ava Scott');
    expect(names).not.toContain('Leo Patel');
    expect(dashboard.body.classes).toHaveLength(1);

    const year7b = await prisma.classroom.findFirst({ where: { name: 'Year 7B' } });
    const year7bEntry = await prisma.attendance.findFirst({ where: { classroomId: year7b!.id, submitted: true } });
    await agent.get(`/api/teacher/attendance/${year7bEntry!.id}/correction`).expect(404);

    const draft = await prisma.attendance.findFirst({ where: { school: { code: 'WBA' }, submitted: false } });
    await agent.get(`/api/teacher/attendance/${draft!.id}/correction`).expect(404);

    const cedar = await prisma.school.findUnique({ where: { code: 'CGS' } });
    const cedarEntry = await prisma.attendance.findFirst({ where: { schoolId: cedar!.id, submitted: true } });
    await agent.get(`/api/teacher/attendance/${cedarEntry!.id}/correction`).expect(404);
  });

  test('teacher submits a request and principal approval updates attendance atomically', async () => {
    const teacher = request.agent(app);
    await login(teacher);
    const assigned = await prisma.teacherAssignment.findFirst({ where: { teacher: { email: 'teacher@willow.example' } } });
    const entry = await prisma.attendance.findFirst({
      where: { classroomId: assigned!.classroomId, submitted: true, corrections: { none: { state: 'pending' } } },
      orderBy: { id: 'asc' }
    });
    const originalStatus = entry!.status;
    const proposed = originalStatus === 'present' ? 'late' : 'present';
    const token = await csrf(teacher);
    const submitted = await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed, reason: 'The original register was marked incorrectly.', version: entry!.version, csrfToken: token })
      .expect(201);
    const correctionId = submitted.body.id as number;
    const afterSubmit = await prisma.attendance.findUnique({ where: { id: entry!.id } });
    expect(afterSubmit!.status).toBe(originalStatus);

    const principal = request.agent(app);
    await login(principal, 'principal@willow.example');
    await principal.get(`/api/principal/requests/${correctionId}`).expect(200);
    const principalToken = await csrf(principal);
    await principal.post(`/api/principal/requests/${correctionId}/decision`)
      .send({ outcome: 'approved', csrfToken: principalToken }).expect(200);

    const updated = await prisma.attendance.findUnique({ where: { id: entry!.id } });
    const correction = await prisma.correctionRequest.findUnique({ where: { id: correctionId }, include: { decision: true } });
    expect(updated!.status).toBe(proposed);
    expect(updated!.version).toBe(entry!.version + 1);
    expect(correction!.state).toBe('approved');
    expect(correction!.decision?.outcome).toBe('approved');
    expect(correction!.decision?.decidedBy).toBe((await prisma.user.findUnique({ where: { email: 'principal@willow.example' } }))!.id);

    const replayToken = await csrf(principal);
    const replay = await principal.post(`/api/principal/requests/${correctionId}/decision`)
      .send({ outcome: 'rejected', csrfToken: replayToken }).expect(409);
    expect(replay.body.error).toMatch(/already been decided/i);
  });

  test('rejection records an audit event without changing attendance', async () => {
    const principal = request.agent(app);
    await login(principal, 'principal@willow.example');
    const correction = await prisma.correctionRequest.findFirst({ where: { school: { code: 'WBA' }, state: 'pending' } });
    const before = await prisma.attendance.findUnique({ where: { id: correction!.attendanceId } });
    const token = await csrf(principal);
    await principal.post(`/api/principal/requests/${correction!.id}/decision`)
      .send({ outcome: 'rejected', csrfToken: token }).expect(200);
    const after = await prisma.attendance.findUnique({ where: { id: correction!.attendanceId } });
    const decision = await prisma.decision.findUnique({ where: { correctionId: correction!.id } });
    expect(after!.status).toBe(before!.status);
    expect(after!.version).toBe(before!.version);
    expect(decision?.outcome).toBe('rejected');
  });

  test('a stale approval rolls back the request decision and audit record', async () => {
    const principal = request.agent(app);
    await login(principal, 'principal@willow.example');
    const correction = await prisma.correctionRequest.findFirst({ where: { school: { code: 'WBA' }, state: 'pending' } });
    await prisma.attendance.update({
      where: { id: correction!.attendanceId },
      data: { status: 'excused', version: { increment: 1 } }
    });
    const token = await csrf(principal);
    await principal.post(`/api/principal/requests/${correction!.id}/decision`)
      .send({ outcome: 'approved', csrfToken: token }).expect(409);
    const after = await prisma.correctionRequest.findUnique({
      where: { id: correction!.id }, include: { decision: true }
    });
    expect(after!.state).toBe('pending');
    expect(after!.decision).toBeNull();
  });

  test('principal cannot read or decide another school request', async () => {
    const principal = request.agent(app);
    await login(principal, 'principal@willow.example');
    const foreign = await prisma.correctionRequest.findFirst({ where: { school: { code: 'CGS' } } });
    await principal.get(`/api/principal/requests/${foreign!.id}`).expect(404);
    const token = await csrf(principal);
    await principal.post(`/api/principal/requests/${foreign!.id}/decision`)
      .send({ outcome: 'approved', csrfToken: token }).expect(404);
    expect((await prisma.correctionRequest.findUnique({ where: { id: foreign!.id } }))!.state).toBe('pending');
  });

  test('validates CSRF, status, reason, stale versions and duplicate pending requests', async () => {
    const teacher = request.agent(app);
    await login(teacher);
    const assignment = await prisma.teacherAssignment.findFirst({ where: { teacher: { email: 'teacher@willow.example' } } });
    const entry = await prisma.attendance.findFirst({ where: { classroomId: assignment!.classroomId, submitted: true, corrections: { none: { state: 'pending' } } } });
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: 'late', reason: 'Good reason.', version: entry!.version, csrfToken: 'invalid' }).expect(403);
    const token = await csrf(teacher);
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: entry!.status, reason: 'Good reason.', version: entry!.version, csrfToken: token }).expect(422);
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: 'late', reason: '  ', version: entry!.version, csrfToken: token }).expect(422);
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: 'late', reason: 'Good reason.', version: 999, csrfToken: token }).expect(409);
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: entry!.status === 'late' ? 'present' : 'late', reason: 'The status was recorded incorrectly.', version: entry!.version, csrfToken: token }).expect(201);
    const duplicateToken = await csrf(teacher);
    await teacher.post(`/api/teacher/attendance/${entry!.id}/corrections`)
      .send({ proposed: entry!.status === 'absent' ? 'present' : 'absent', reason: 'A second request should not be possible.', version: entry!.version, csrfToken: duplicateToken }).expect(409);
  });

  test('role violations return 403 and unauthenticated reads return 401', async () => {
    const anonymous = request.agent(app);
    await anonymous.get('/api/teacher/dashboard').expect(401);
    const teacher = request.agent(app);
    await login(teacher);
    await teacher.get('/api/principal/dashboard').expect(403);
    const token = await csrf(teacher);
    await teacher.post('/api/auth/logout').send({ csrfToken: token }).expect(200);
  });

  test('concurrent principal decisions serialize and only one outcome is committed', async () => {
    const firstPrincipal = request.agent(app);
    const secondPrincipal = request.agent(app);
    await Promise.all([
      login(firstPrincipal, 'principal@willow.example'),
      login(secondPrincipal, 'principal@willow.example')
    ]);
    const correction = await prisma.correctionRequest.findFirst({ where: { school: { code: 'WBA' }, state: 'pending' } });
    const [firstToken, secondToken] = await Promise.all([csrf(firstPrincipal), csrf(secondPrincipal)]);
    const outcomes = await Promise.all([
      firstPrincipal.post(`/api/principal/requests/${correction!.id}/decision`)
        .send({ outcome: 'approved', csrfToken: firstToken }),
      secondPrincipal.post(`/api/principal/requests/${correction!.id}/decision`)
        .send({ outcome: 'rejected', csrfToken: secondToken })
    ]);
    expect(outcomes.map((response) => response.status).sort()).toEqual([200, 409]);
    const finalCorrection = await prisma.correctionRequest.findUnique({
      where: { id: correction!.id }, include: { decision: true }
    });
    expect(finalCorrection!.state).toBe(finalCorrection!.decision!.outcome);
    expect(await prisma.decision.count({ where: { correctionId: correction!.id } })).toBe(1);
  });

  test('database composite foreign keys reject cross-school correction writes', async () => {
    const willow = await prisma.school.findUnique({ where: { code: 'WBA' } });
    const cedarAttendance = await prisma.attendance.findFirst({ where: { school: { code: 'CGS' }, submitted: true } });
    const willowTeacher = await prisma.user.findUnique({ where: { email: 'teacher@willow.example' } });
    await expect(prisma.correctionRequest.create({
      data: {
        schoolId: willow!.id,
        classroomId: cedarAttendance!.classroomId,
        attendanceId: cedarAttendance!.id,
        requestedBy: willowTeacher!.id,
        originalStatus: cedarAttendance!.status,
        proposedStatus: cedarAttendance!.status === 'late' ? 'present' : 'late',
        originalVersion: cedarAttendance!.version,
        reason: 'Attempt at cross-school write'
      }
    })).rejects.toBeDefined();
  });
});
