import type { Prisma, PrismaClient } from '@prisma/client';
import { HttpError, requireRole } from './security';

export const STATUSES = ['present', 'absent', 'late', 'excused'] as const;
export const OUTCOMES = ['approved', 'rejected'] as const;
export type AttendanceStatus = (typeof STATUSES)[number];
export type DecisionOutcome = (typeof OUTCOMES)[number];

const assignmentWhere = (teacherId: number, schoolId: number) => ({
  teacherId,
  schoolId
});

export async function getTeacherClasses(prisma: PrismaClient, user: Express.User) {
  requireRole(user, 'teacher');
  return prisma.classroom.findMany({
    where: { schoolId: user.schoolId, assignments: { some: assignmentWhere(user.id, user.schoolId) } },
    orderBy: { name: 'asc' }
  });
}

export async function getAttendanceForTeacher(prisma: PrismaClient, user: Express.User, attendanceId: number) {
  requireRole(user, 'teacher');
  const assignedClassrooms = await prisma.teacherAssignment.findMany({
    where: assignmentWhere(user.id, user.schoolId), select: { classroomId: true }
  });
  const classroomIds = assignedClassrooms.map((item) => item.classroomId);
  const entry = await prisma.attendance.findFirst({
    where: {
      id: attendanceId,
      schoolId: user.schoolId,
      submitted: true,
      classroomId: { in: classroomIds }
    },
    include: { student: true, classroom: true }
  });
  if (!entry) {
    throw new HttpError(404, 'Attendance entry not found or not available to your account.');
  }
  return entry;
}

export async function getTeacherDashboard(
  prisma: PrismaClient,
  user: Express.User,
  classroomId?: number,
  status?: string
) {
  requireRole(user, 'teacher');
  const classes = await getTeacherClasses(prisma, user);
  if (classroomId !== undefined && !classes.some((classroom) => classroom.id === classroomId)) {
    throw new HttpError(404, 'Class not found or not assigned to you.');
  }
  if (status && !STATUSES.includes(status as AttendanceStatus)) {
    throw new HttpError(422, 'Choose a valid attendance filter.');
  }
  const classIds = classes.map((classroom) => classroom.id);
  const baseWhere: Prisma.AttendanceWhereInput = {
    schoolId: user.schoolId,
    submitted: true,
    classroomId: { in: classIds }
  };
  const allEntries = await prisma.attendance.findMany({
    where: baseWhere,
    include: { student: true, classroom: true, corrections: { where: { state: 'pending' }, select: { id: true }, take: 1 } },
    orderBy: [{ attendanceDate: 'desc' }, { classroom: { name: 'asc' } }, { student: { name: 'asc' } }]
  });
  const filteredEntries = await prisma.attendance.findMany({
    where: {
      ...baseWhere,
      ...(classroomId ? { classroomId } : {}),
      ...(status ? { status } : {})
    },
    include: { student: true, classroom: true, corrections: { where: { state: 'pending' }, select: { id: true }, take: 1 } },
    orderBy: [{ attendanceDate: 'desc' }, { classroom: { name: 'asc' } }, { student: { name: 'asc' } }]
  });
  const history = await getCorrectionRows(prisma, user, { own: true });
  return {
    classes,
    rows: filteredEntries.map((entry) => ({
      attendance: entry,
      student: entry.student,
      classroom: entry.classroom,
      pendingId: entry.corrections[0]?.id ?? null
    })),
    total: allEntries.length,
    pending: history.filter((row) => row.state === 'pending').length,
    completed: history.filter((row) => row.state !== 'pending').length,
    history
  };
}

export async function getCorrectionRows(
  prisma: PrismaClient,
  user: Express.User,
  options: { own?: boolean; state?: string; correctionId?: number } = {}
) {
  const own = options.own ?? false;
  if (own) requireRole(user, 'teacher');
  else requireRole(user, 'principal');

  const where: Prisma.CorrectionRequestWhereInput = { schoolId: user.schoolId };
  if (own) {
    const classes = await prisma.teacherAssignment.findMany({
      where: assignmentWhere(user.id, user.schoolId), select: { classroomId: true }
    });
    where.requestedBy = user.id;
    where.classroomId = { in: classes.map((c) => c.classroomId) };
  }
  if (options.state) where.state = options.state;
  if (options.correctionId !== undefined) where.id = options.correctionId;

  const rows = await prisma.correctionRequest.findMany({
    where,
    include: {
      attendance: { include: { student: true, classroom: true } },
      requester: { select: { id: true, name: true, role: true } },
      decision: { include: { decider: { select: { id: true, name: true, role: true } } } }
    },
    orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }]
  });
  return rows.map((row) => ({
    ...row,
    student: row.attendance.student,
    classroom: row.attendance.classroom,
    requester: row.requester,
    decision: row.decision ? { ...row.decision, decider: row.decision.decider } : null
  }));
}

export async function getTeacherCorrectionForm(prisma: PrismaClient, user: Express.User, attendanceId: number) {
  const entry = await getAttendanceForTeacher(prisma, user, attendanceId);
  const pending = await prisma.correctionRequest.findFirst({
    where: { attendanceId: entry.id, schoolId: user.schoolId, state: 'pending' },
    select: { id: true }
  });
  return { entry, student: entry.student, classroom: entry.classroom, pending: Boolean(pending) };
}

export async function createCorrectionRequest(
  prisma: PrismaClient,
  user: Express.User,
  attendanceId: number,
  proposed: string,
  reasonInput: string,
  expectedVersion: number
): Promise<number> {
  requireRole(user, 'teacher');
  const reason = reasonInput.trim();
  if (!STATUSES.includes(proposed as AttendanceStatus)) {
    throw new HttpError(422, 'Choose a valid proposed attendance status.');
  }
  if (reason.length < 5 || reason.length > 1000) {
    throw new HttpError(422, 'Enter a reason between 5 and 1,000 characters.');
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new HttpError(422, 'A valid attendance version is required.');
  }

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM attendance WHERE id = ${attendanceId} AND school_id = ${user.schoolId} FOR UPDATE`;
      const assignments = await tx.teacherAssignment.findMany({
        where: assignmentWhere(user.id, user.schoolId), select: { classroomId: true }
      });
      const classroomIds = assignments.map((assignment) => assignment.classroomId);
      const entry = await tx.attendance.findFirst({
        where: { id: attendanceId, schoolId: user.schoolId, submitted: true, classroomId: { in: classroomIds } }
      });
      if (!entry) throw new HttpError(404, 'Attendance entry not found or not available to your account.');
      if (entry.version !== expectedVersion) {
        throw new HttpError(409, 'Attendance has changed since you opened this form. Review its current status and try again.');
      }
      if (proposed === entry.status) {
        throw new HttpError(422, 'The proposed status must differ from the current status.');
      }
      const pending = await tx.correctionRequest.findFirst({
        where: { attendanceId: entry.id, schoolId: user.schoolId, state: 'pending' }, select: { id: true }
      });
      if (pending) throw new HttpError(409, 'This attendance entry already has a pending correction request.');

      const correction = await tx.correctionRequest.create({
        data: {
          schoolId: user.schoolId,
          classroomId: entry.classroomId,
          attendanceId: entry.id,
          requestedBy: user.id,
          originalStatus: entry.status,
          proposedStatus: proposed,
          originalVersion: entry.version,
          reason,
          state: 'pending'
        }
      });
      return correction.id;
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (isUniqueConflict(error)) {
      throw new HttpError(409, 'The correction could not be saved. Another request may already be pending.');
    }
    throw error;
  }
}

export async function getPrincipalDashboard(prisma: PrismaClient, user: Express.User) {
  requireRole(user, 'principal');
  const rows = await getCorrectionRows(prisma, user);
  const queue = rows.filter((row) => row.state === 'pending');
  const history = rows.filter((row) => row.state !== 'pending');
  return {
    queue,
    history,
    approved: history.filter((row) => row.state === 'approved').length,
    rejected: history.filter((row) => row.state === 'rejected').length
  };
}

export async function getPrincipalCorrection(prisma: PrismaClient, user: Express.User, correctionId: number) {
  requireRole(user, 'principal');
  const row = await prisma.correctionRequest.findFirst({
    where: { id: correctionId, schoolId: user.schoolId },
    include: {
      attendance: { include: { student: true, classroom: true } },
      requester: { select: { id: true, name: true, role: true } },
      decision: { include: { decider: { select: { id: true, name: true, role: true } } } }
    }
  });
  if (!row) throw new HttpError(404, 'Correction request not found or not available to your school.');
  return {
    ...row,
    attendance: row.attendance,
    student: row.attendance.student,
    classroom: row.attendance.classroom,
    requester: row.requester,
    decision: row.decision ? { ...row.decision, decider: row.decision.decider } : null
  };
}

export async function decideCorrection(
  prisma: PrismaClient,
  user: Express.User,
  correctionId: number,
  outcome: string
): Promise<DecisionOutcome> {
  requireRole(user, 'principal');
  if (!OUTCOMES.includes(outcome as DecisionOutcome)) throw new HttpError(422, 'Choose approve or reject.');
  const decidedOutcome = outcome as DecisionOutcome;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM correction_requests WHERE id = ${correctionId} AND school_id = ${user.schoolId} FOR UPDATE`;
      const correction = await tx.correctionRequest.findFirst({
        where: { id: correctionId, schoolId: user.schoolId }
      });
      if (!correction) throw new HttpError(404, 'Correction request not found or not available to your school.');
      if (correction.state !== 'pending') {
        throw new HttpError(409, 'This request has already been decided. No changes were made.');
      }
      const claim = await tx.correctionRequest.updateMany({
        where: { id: correctionId, schoolId: user.schoolId, state: 'pending' },
        data: { state: decidedOutcome }
      });
      if (claim.count !== 1) throw new HttpError(409, 'Another decision has already been recorded.');

      if (decidedOutcome === 'approved') {
        await tx.$queryRaw`SELECT id FROM attendance WHERE id = ${correction.attendanceId} AND school_id = ${user.schoolId} AND classroom_id = ${correction.classroomId} FOR UPDATE`;
        const entry = await tx.attendance.findFirst({
          where: {
            id: correction.attendanceId,
            schoolId: user.schoolId,
            classroomId: correction.classroomId
          }
        });
        if (!entry || !entry.submitted || entry.version !== correction.originalVersion || entry.status !== correction.originalStatus) {
          throw new HttpError(409, 'Attendance has changed since this request was made. Reject the stale request and ask for a new one.');
        }
        await tx.attendance.update({
          where: { id: entry.id },
          data: { status: correction.proposedStatus, version: { increment: 1 }, updatedAt: new Date() }
        });
      }
      await tx.decision.create({
        data: {
          correctionId: correction.id,
          schoolId: user.schoolId,
          decidedBy: user.id,
          outcome: decidedOutcome
        }
      });
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (isUniqueConflict(error)) {
      throw new HttpError(409, 'A conflicting decision was detected. No additional changes were saved.');
    }
    throw error;
  }
  return decidedOutcome;
}

function isUniqueConflict(error: unknown): boolean {
  const candidate = error as { code?: string; meta?: { code?: string } } | null;
  return candidate?.code === 'P2002' || candidate?.code === 'P2004' || candidate?.meta?.code === '23505';
}
