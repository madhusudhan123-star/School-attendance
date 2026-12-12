import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from './security';

export const DEMO_PASSWORD = 'DemoSchool2026!';

export async function seed(prisma: PrismaClient): Promise<boolean> {
  if (await prisma.school.count() > 0) return false;

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const schools = [
    {
      name: 'Willowbrook Academy', code: 'WBA', domain: 'willow',
      teacherName: 'Olivia Bennett', principalName: 'James Carter', otherName: 'Priya Shah',
      students: ['Amelia Brooks', 'Noah Clarke', 'Isla Morgan', 'Leo Patel', 'Sofia Reed', 'Ethan Wells']
    },
    {
      name: 'Cedar Grove School', code: 'CGS', domain: 'cedar',
      teacherName: 'Maya Collins', principalName: 'Daniel Hughes', otherName: 'Hannah Lewis',
      students: ['Ava Scott', 'Oliver Grant', 'Mia Foster', 'Lucas Green', 'Freya Ward', 'Arthur King']
    }
  ];

  await prisma.$transaction(async (tx) => {
    for (const spec of schools) {
      const school = await tx.school.create({ data: { name: spec.name, code: spec.code } });
      const teacher = await tx.user.create({
        data: { schoolId: school.id, name: spec.teacherName, email: `teacher@${spec.domain}.example`, role: 'teacher', passwordHash }
      });
      const principal = await tx.user.create({
        data: { schoolId: school.id, name: spec.principalName, email: `principal@${spec.domain}.example`, role: 'principal', passwordHash }
      });
      const otherTeacher = await tx.user.create({
        data: { schoolId: school.id, name: spec.otherName, email: `teacher2@${spec.domain}.example`, role: 'teacher', passwordHash }
      });
      const firstClass = await tx.classroom.create({ data: { schoolId: school.id, name: 'Year 7A' } });
      const secondClass = await tx.classroom.create({ data: { schoolId: school.id, name: 'Year 7B' } });
      await tx.teacherAssignment.createMany({
        data: [
          { teacherId: teacher.id, classroomId: firstClass.id, schoolId: school.id },
          { teacherId: otherTeacher.id, classroomId: secondClass.id, schoolId: school.id }
        ]
      });

      const entries: Array<{ id: number; studentId: number; status: string; version: number; classroomId: number }> = [];
      const seededStatuses = ['absent', 'late', 'present', 'present', 'excused', 'present'];
      for (let i = 0; i < spec.students.length; i += 1) {
        const classroom = i < 3 ? firstClass : secondClass;
        const student = await tx.student.create({
          data: { schoolId: school.id, classroomId: classroom.id, name: spec.students[i], rollNumber: `${spec.code}-${String(i + 1).padStart(3, '0')}` }
        });
        for (let offset = 0; offset < 3; offset += 1) {
          const attendance = await tx.attendance.create({
            data: {
              schoolId: school.id,
              classroomId: classroom.id,
              studentId: student.id,
              attendanceDate: new Date(today.getTime() - (offset + 1) * 86_400_000),
              status: seededStatuses[(i + offset) % seededStatuses.length],
              submitted: true
            }
          });
          entries.push({ id: attendance.id, studentId: student.id, status: attendance.status, version: attendance.version, classroomId: classroom.id });
        }
      }

      const firstEntry = entries[0];
      await tx.correctionRequest.create({
        data: {
          schoolId: school.id,
          classroomId: firstEntry.classroomId,
          attendanceId: firstEntry.id,
          requestedBy: teacher.id,
          originalStatus: firstEntry.status,
          proposedStatus: 'present',
          originalVersion: firstEntry.version,
          reason: 'The student arrived before registration closed. The register was marked in error.',
          state: 'pending'
        }
      });
      await tx.attendance.create({
        data: {
          schoolId: school.id,
          classroomId: firstClass.id,
          studentId: entries[0].studentId,
          attendanceDate: today,
          status: 'present',
          submitted: false
        }
      });
      // Principal is created in the same transaction to preserve deterministic demo setup.
      void principal;
    }
  });
  return true;
}

async function main() {
  const environment = process.env.APP_ENV ?? 'development';
  if (environment !== 'development') {
    throw new Error('Fictional demo seeding is allowed only in development.');
  }
  const prisma = new PrismaClient();
  try {
    process.stdout.write(await seed(prisma) ? 'Demo schools created.\n' : 'Demo data already exists.\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
