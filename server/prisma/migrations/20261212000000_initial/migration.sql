CREATE TABLE "schools" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "schools_name_key" ON "schools"("name");
CREATE UNIQUE INDEX "schools_code_key" ON "schools"("code");

CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_role_valid" CHECK ("role" IN ('teacher','principal')),
    CONSTRAINT "users_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "users_id_school_id_key" ON "users"("id", "school_id");
CREATE INDEX "users_school_id_idx" ON "users"("school_id");

CREATE TABLE "classrooms" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    CONSTRAINT "classrooms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "classrooms_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "classrooms_id_school_id_key" ON "classrooms"("id", "school_id");
CREATE UNIQUE INDEX "classrooms_school_id_name_key" ON "classrooms"("school_id", "name");
CREATE INDEX "classrooms_school_id_idx" ON "classrooms"("school_id");

CREATE TABLE "teacher_assignments" (
    "teacher_id" INTEGER NOT NULL,
    "classroom_id" INTEGER NOT NULL,
    "school_id" INTEGER NOT NULL,
    CONSTRAINT "teacher_assignments_pkey" PRIMARY KEY ("teacher_id", "classroom_id"),
    CONSTRAINT "teacher_assignments_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "teacher_assignments_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "teacher_assignments_teacher_fkey" FOREIGN KEY ("teacher_id", "school_id") REFERENCES "users"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "teacher_assignments_classroom_fkey" FOREIGN KEY ("classroom_id", "school_id") REFERENCES "classrooms"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "teacher_assignments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "students" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "classroom_id" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "roll_number" VARCHAR(20) NOT NULL,
    CONSTRAINT "students_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "students_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "students_classroom_fkey" FOREIGN KEY ("classroom_id", "school_id") REFERENCES "classrooms"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "students_id_school_id_classroom_id_key" ON "students"("id", "school_id", "classroom_id");
CREATE UNIQUE INDEX "students_school_id_roll_number_key" ON "students"("school_id", "roll_number");
CREATE INDEX "students_classroom_id_idx" ON "students"("classroom_id");

CREATE TABLE "attendance" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "classroom_id" INTEGER NOT NULL,
    "student_id" INTEGER NOT NULL,
    "attendance_date" DATE NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "submitted" BOOLEAN NOT NULL DEFAULT TRUE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_classroom_fkey" FOREIGN KEY ("classroom_id", "school_id") REFERENCES "classrooms"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_student_fkey" FOREIGN KEY ("student_id", "school_id", "classroom_id") REFERENCES "students"("id", "school_id", "classroom_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "attendance_status_valid" CHECK ("status" IN ('present','absent','late','excused')),
    CONSTRAINT "attendance_version_valid" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "attendance_id_school_id_classroom_id_key" ON "attendance"("id", "school_id", "classroom_id");
CREATE UNIQUE INDEX "attendance_student_id_attendance_date_key" ON "attendance"("student_id", "attendance_date");
CREATE INDEX "ix_attendance_school_class_date" ON "attendance"("school_id", "classroom_id", "attendance_date");

CREATE TABLE "correction_requests" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "classroom_id" INTEGER NOT NULL,
    "attendance_id" INTEGER NOT NULL,
    "requested_by" INTEGER NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "original_status" VARCHAR(12) NOT NULL,
    "proposed_status" VARCHAR(12) NOT NULL,
    "original_version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'pending',
    CONSTRAINT "correction_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "correction_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_classroom_fkey" FOREIGN KEY ("classroom_id", "school_id") REFERENCES "classrooms"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_attendance_fkey" FOREIGN KEY ("attendance_id", "school_id", "classroom_id") REFERENCES "attendance"("id", "school_id", "classroom_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_requester_fkey" FOREIGN KEY ("requested_by", "school_id") REFERENCES "users"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "correction_state_valid" CHECK ("state" IN ('pending','approved','rejected')),
    CONSTRAINT "correction_status_valid" CHECK ("original_status" IN ('present','absent','late','excused') AND "proposed_status" IN ('present','absent','late','excused')),
    CONSTRAINT "correction_status_changed" CHECK ("original_status" <> "proposed_status"),
    CONSTRAINT "correction_reason_valid" CHECK (length(trim("reason")) BETWEEN 5 AND 1000),
    CONSTRAINT "correction_version_valid" CHECK ("original_version" >= 1)
);
CREATE UNIQUE INDEX "correction_requests_id_school_id_key" ON "correction_requests"("id", "school_id");
CREATE INDEX "ix_correction_queue" ON "correction_requests"("school_id", "state", "requested_at");
CREATE UNIQUE INDEX "uq_pending_attendance" ON "correction_requests"("attendance_id") WHERE "state" = 'pending';

CREATE TABLE "decisions" (
    "correction_id" INTEGER NOT NULL,
    "school_id" INTEGER NOT NULL,
    "decided_by" INTEGER NOT NULL,
    "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" VARCHAR(12) NOT NULL,
    CONSTRAINT "decisions_pkey" PRIMARY KEY ("correction_id"),
    CONSTRAINT "decisions_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "correction_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "decisions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "decision_correction_fkey" FOREIGN KEY ("correction_id", "school_id") REFERENCES "correction_requests"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "decision_decider_fkey" FOREIGN KEY ("decided_by", "school_id") REFERENCES "users"("id", "school_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "decisions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "decision_outcome_valid" CHECK ("outcome" IN ('approved','rejected'))
);
